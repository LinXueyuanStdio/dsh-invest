/**
 * 本机动态分组跟踪。排期跨宿主重启，按作用域隔离；价格和历史不进可分享的 watchlist.json。
 * 一次连续入选只占一行。移出后封存，重新入选有新的 membership。
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout, clearTimeout } from 'node:timers';
import { DatabaseSync } from 'node:sqlite';
import { instrumentRefKey } from 'dsh-invest/identity';
import type { InvestOutboxService } from 'dsh-invest';
import type { WatchlistGroup, WatchlistHostService, WatchlistItem, WatchlistScope } from 'dsh-invest/client/service';
import { DEFAULT_TRACKING, type SelectionPeriod, type TrackingSettings, type TrackingSnapshot } from '../shared/tracking.ts';
import type { CatalogScreenRowLike } from './dynamic.ts';

interface Options {
  readonly file: string;
  readonly service: WatchlistHostService;
  readonly outbox: () => InvestOutboxService | undefined;
  readonly warn: (message: string) => void;
}

interface Plan extends Omit<TrackingSettings, 'notify'> {
  notify: number;
  scope: string;
  gid: string;
  nextAt: number | null;
}

interface Period {
  id: string;
  venue: string;
  market: string | null;
  ticker: string;
  name: string | null;
  enteredAt: number;
  lastSeen: number;
  exitedAt: number | null;
  entryPrice: number | null;
  exitPrice: number | null;
}

const PAGE = 100;
const scopeKey = (scope: WatchlistScope) => scope.kind === 'global' ? '' : scope.workspace;
const validPrice = (value?: number): value is number => value !== undefined && Number.isFinite(value) && value > 0;

/** 宿主当地的日历日，跨夏令时也只算一天。 */
function day(at: number): number {
  const date = new Date(at);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

export function nextRun(settings: Pick<TrackingSettings, 'time' | 'frequency'>, now: number): number | null {
  if (settings.frequency === 'off') return null;
  const next = new Date(now);
  next.setHours(Number(settings.time.slice(0, 2)), Number(settings.time.slice(3)), 0, 0);
  if (next.getTime() <= now) next.setDate(next.getDate() + 1);
  while (settings.frequency === 'weekdays' && (next.getDay() === 0 || next.getDay() === 6)) {
    next.setDate(next.getDate() + 1);
  }
  return next.getTime();
}

function periodOf(row: Period, current?: number): SelectionPeriod {
  const price = row.exitedAt === null ? current : row.exitPrice ?? undefined;
  const entryPrice = row.entryPrice ?? undefined;
  return {
    id: row.id, venue: row.venue, market: row.market ?? undefined, ticker: row.ticker, name: row.name ?? undefined,
    enteredAt: row.enteredAt, exitedAt: row.exitedAt ?? undefined,
    days: Math.max(1, day(row.lastSeen) - day(row.enteredAt) + 1),
    entryPrice, price,
    changePct: price === undefined || entryPrice === undefined ? undefined : (price / entryPrice - 1) * 100,
  };
}

export class DynamicTracker {
  private readonly db: DatabaseSync;
  private closed = false;
  private running = false;

  private readonly options: Options;

  constructor(options: Options) {
    this.options = options;
    mkdirSync(dirname(options.file), { recursive: true });
    this.db = new DatabaseSync(options.file);
    this.db.exec(`
      PRAGMA busy_timeout=1500;
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS plans (
        scope TEXT, gid TEXT, frequency TEXT, time TEXT, notify INTEGER, nextAt INTEGER,
        PRIMARY KEY(scope,gid)
      );
      CREATE TABLE IF NOT EXISTS periods (
        scope TEXT, gid TEXT, id TEXT, venue TEXT, market TEXT, ticker TEXT, name TEXT,
        enteredAt INTEGER, lastSeen INTEGER, exitedAt INTEGER, entryPrice REAL, exitPrice REAL,
        PRIMARY KEY(scope,gid,id)
      );
      CREATE INDEX IF NOT EXISTS by_exit ON periods(scope,gid,exitedAt);
    `);
  }

  close(): void {
    this.closed = true;
    this.db.close();
  }

  private plan(scope: string, gid: string): Plan | undefined {
    return this.db.prepare('SELECT * FROM plans WHERE scope=? AND gid=?').get(scope, gid) as unknown as Plan | undefined;
  }

  /** 缺报价不影响入选记录，也不用后来某天的报价倒填入选价。 */
  private async prices(scope: WatchlistScope, items: readonly WatchlistItem[]): Promise<Map<string, number>> {
    const prices = new Map<string, number>();
    if (!items.length || typeof this.options.service.getQuotes !== 'function') return prices;
    let cancel: (() => void) | undefined;
    try {
      const result = await Promise.race([
        this.options.service.getQuotes(scope, items.map(({ venue, market, ticker }) => ({ venue, market, ticker }))),
        new Promise<undefined>((resolve) => {
          const timer = setTimeout(() => resolve(undefined), 3000);
          cancel = () => clearTimeout(timer);
        }),
      ]);
      if (result?.ok) for (const quote of result.quotes) {
        if (!quote.stale && validPrice(quote.price)) prices.set(quote.key, quote.price);
      }
    } catch {
      this.options.warn('动态跟踪暂时无法读取报价');
    } finally {
      cancel?.();
    }
    return prices;
  }

  async record(scope: WatchlistScope, group: WatchlistGroup, before: readonly WatchlistItem[],
    after: readonly WatchlistItem[], rows: readonly CatalogScreenRowLike[], at: number): Promise<void> {
    if (this.closed) return;
    const key = scopeKey(scope);
    const gid = group.id;
    const previous = before.filter((item) => item.groupId === gid);
    const members = after.filter((item) => item.groupId === gid);
    const oldIds = new Set(previous.map((item) => item.id));
    const newIds = new Set(members.map((item) => item.id));
    const entered = members.filter((item) => !oldIds.has(item.id));
    const exited = previous.filter((item) => !newIds.has(item.id));
    const prices = new Map<string, number>();
    for (const row of rows) {
      if (validPrice(row.price) && !prices.has(instrumentRefKey(row))) prices.set(instrumentRefKey(row), row.price);
    }
    const insert = this.db.prepare(`INSERT OR IGNORE INTO periods
      (scope,gid,id,venue,market,ticker,name,enteredAt,lastSeen,entryPrice) VALUES (?,?,?,?,?,?,?,?,?,?)`);
    const seen = this.db.prepare('UPDATE periods SET lastSeen=?,name=? WHERE scope=? AND gid=? AND id=?');
    const exit = this.db.prepare('UPDATE periods SET exitedAt=? WHERE scope=? AND gid=? AND id=? AND exitedAt IS NULL');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      // 升级前已有的成员沿用 addedAt，但不能拿今天的价格冒充当时的入选价。
      for (const item of [...members, ...exited]) {
        insert.run(key, gid, item.id, item.venue, item.market ?? null, item.ticker, item.name ?? null,
          item.addedAt, item.addedAt, oldIds.has(item.id) ? null : prices.get(instrumentRefKey(item)) ?? null);
        if (newIds.has(item.id)) seen.run(at, item.name ?? null, key, gid, item.id);
        else exit.run(at, key, gid, item.id);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    if ((entered.length || exited.length) && this.plan(key, gid)?.notify) {
      const line = (label: string, list: WatchlistItem[]) => list.length === 0 ? '' :
        `${label} ${list.length} · ${list.map((item) => item.name || item.ticker).join('、').slice(0, 950)}`;
      try {
        this.options.outbox()?.push({
          kind: 'system', source: 'dsh-invest-watchlist', title: `自选变化 · ${group.name}`.slice(0, 200),
          body: [line('入选', entered), line('移出', exited)].filter(Boolean).join('\n'),
        });
      } catch {
        this.options.warn('动态跟踪消息未能写入消息中心');
      }
    }
    const missing = entered.filter((item) => !prices.has(instrumentRefKey(item)));
    if (!missing.length && !exited.length) return;
    const quotes = await this.prices(scope, [...missing, ...exited]);
    if (this.closed) return;
    for (const item of [...missing, ...exited]) {
      const price = quotes.get(instrumentRefKey(item));
      if (price === undefined) continue;
      const field = newIds.has(item.id) ? 'entryPrice' : 'exitPrice';
      this.db.prepare(`UPDATE periods SET ${field}=? WHERE scope=? AND gid=? AND id=?`).run(price, key, gid, item.id);
    }
  }

  async snapshot(scope: WatchlistScope, gid: string, offset = 0, settings?: TrackingSettings): Promise<TrackingSnapshot> {
    const read = await this.options.service.get(scope);
    if (!read.ok || !read.document.groups.some((group) => group.id === gid && group.dynamic)) {
      throw new Error('动态分组不存在');
    }
    const key = scopeKey(scope);
    if (settings) {
      this.db.prepare('INSERT OR REPLACE INTO plans(scope,gid,frequency,time,notify,nextAt) VALUES(?,?,?,?,?,?)')
        .run(key, gid, settings.frequency, settings.time, Number(settings.notify), nextRun(settings, Date.now()));
    }
    const plan = this.plan(key, gid);
    const members = read.document.items.filter((item) => item.groupId === gid);
    const active = this.db.prepare('SELECT * FROM periods WHERE scope=? AND gid=? AND exitedAt IS NULL')
      .all(key, gid) as unknown as Period[];
    const byId = new Map(active.map((row) => [row.id, row]));
    const history = this.db.prepare(`SELECT * FROM periods WHERE scope=? AND gid=? AND exitedAt IS NOT NULL
      ORDER BY exitedAt DESC, id LIMIT ? OFFSET ?`).all(key, gid, PAGE + 1, offset) as unknown as Period[];
    const quotes = await this.prices(scope, members);
    return {
      settings: plan ? { frequency: plan.frequency, time: plan.time, notify: Boolean(plan.notify) } : DEFAULT_TRACKING,
      nextAt: plan?.nextAt ?? undefined,
      current: members.map((item) => periodOf(byId.get(item.id) ?? {
        id: item.id, venue: item.venue, market: item.market ?? null, ticker: item.ticker, name: item.name ?? null,
        enteredAt: item.addedAt, lastSeen: item.addedAt, exitedAt: null, entryPrice: null, exitPrice: null,
      }, quotes.get(instrumentRefKey(item)))),
      history: history.slice(0, PAGE).map((row) => periodOf(row)),
      more: history.length > PAGE,
    };
  }

  /** 多个宿主共享同一排期，先原子领取。停机错过多次只补一次。 */
  async tick(refresh: (scope: WatchlistScope, gid: string) => Promise<unknown>, now = Date.now(),
    ready: () => boolean = () => true): Promise<void> {
    if (this.closed || this.running) return;
    this.running = true;
    try {
      const due = this.db.prepare('SELECT * FROM plans WHERE nextAt<=? ORDER BY nextAt').all(now) as unknown as Plan[];
      if (!due.length || !ready()) return;
      for (const plan of due) {
        if (this.closed) return;
        const scope: WatchlistScope = plan.scope ? { kind: 'workspace', workspace: plan.scope } : { kind: 'global' };
        try {
          const read = await this.options.service.get(scope);
          if (this.closed || !read.ok) continue;
          if (!read.document.groups.some((group) => group.id === plan.gid && group.dynamic)) {
            this.db.prepare('DELETE FROM plans WHERE scope=? AND gid=? AND nextAt=?').run(plan.scope, plan.gid, plan.nextAt);
            continue;
          }
          const claim = this.db.prepare('UPDATE plans SET nextAt=? WHERE scope=? AND gid=? AND nextAt=?')
            .run(nextRun(plan, now), plan.scope, plan.gid, plan.nextAt);
          if (claim.changes) await refresh(scope, plan.gid);
        } catch {
          this.options.warn('动态分组定时刷新失败');
        }
      }
    } finally {
      this.running = false;
    }
  }
}
