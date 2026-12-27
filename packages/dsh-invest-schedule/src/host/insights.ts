import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { instrumentRefKey } from 'dsh-invest/identity';
import type { InvestOutboxService, InvestReadsService, InvestScheduleService } from 'dsh-invest';
import type { WatchlistDocument, WatchlistHostService, WatchlistScope } from 'dsh-invest/client/service';
import { DEFAULT_INSIGHTS, METRICS, type InsightKind, type InsightReport, type InsightSettings, type InsightView } from '../shared/insights.ts';
import type { EventLlmLike } from './event/runtime.ts';
import { brief, scan, untilAbort, type InsightRow, type Model, type SignalState } from './insight-analysis.ts';

const settingsSchema = z.strictObject({
  groupId: z.string().max(256), enabled: z.boolean(), locale: z.enum(['zh', 'en']),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), weekdays: z.boolean(), ai: z.boolean(),
  every: z.number().int().min(1).max(60), cooldown: z.number().int().min(0).max(1440),
  combine: z.enum(['all', 'any']), limits: z.partialRecord(z.enum(METRICS), z.number().positive().max(100000)),
});

export const insightRequestSchema = z.strictObject({
  scope: z.enum(['workspace', 'global']), action: z.enum(['read', 'run', 'save']),
  settings: settingsSchema.optional(), locale: z.enum(['zh', 'en']),
}).refine((value) => (value.action === 'save') === (value.settings !== undefined));

interface Options {
  file: string;
  lists: WatchlistHostService;
  outbox(): InvestOutboxService | undefined;
  reads(): InvestReadsService | undefined;
  llm(): EventLlmLike | undefined;
  model(): Model | undefined;
}

interface Plan {
  id: number;
  root: string;
  kind: InsightKind;
  settings: InsightSettings;
  next: number | null;
  state: SignalState;
  last?: InsightReport;
  history: InsightReport[];
}

export function nextInsightAt(kind: InsightKind, settings: InsightSettings, now: number): number | null {
  if (!settings.enabled) return null;
  if (kind === 'moves') return now + settings.every * 60_000;
  const date = new Date(now);
  date.setHours(Number(settings.time.slice(0, 2)), Number(settings.time.slice(3)), 0, 0);
  if (date.getTime() <= now) date.setDate(date.getDate() + 1);
  while (settings.weekdays && (date.getDay() === 0 || date.getDay() === 6)) date.setDate(date.getDate() + 1);
  return date.getTime();
}

const titleOf = (kind: InsightKind) => kind === 'brief'
  ? { zh: '每日投资简报', en: 'Daily investment brief' }
  : { zh: '智能异动监控', en: 'Watchlist signals' };

const rootOf = (scope: WatchlistScope) => scope.kind === 'global' ? '' : scope.workspace;
const scopeOf = (root: string): WatchlistScope => root ? { kind: 'workspace', workspace: root } : { kind: 'global' };

/** 每个作用域独立排期和去重。只有保存后开启的任务才注册核心调度器。 */
export class InsightService {
  private readonly options: Options;
  private readonly db: DatabaseSync;
  private scheduler?: InvestScheduleService;
  private readonly remove = new Map<number, () => void>();
  private readonly busy = new Set<number>();
  private readonly stop = new AbortController();

  constructor(options: Options) {
    this.options = options;
    mkdirSync(dirname(options.file), { recursive: true });
    this.db = new DatabaseSync(options.file);
    this.db.exec(`
      PRAGMA busy_timeout=1500;
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS plans (
        id INTEGER PRIMARY KEY, root TEXT NOT NULL, kind TEXT NOT NULL, settings TEXT NOT NULL,
        next INTEGER, state TEXT DEFAULT '{}', last TEXT DEFAULT 'null', history TEXT DEFAULT '[]',
        UNIQUE(root,kind)
      );
    `);
  }

  close(): void {
    this.stop.abort();
    this.attach(undefined);
    this.db.close();
  }

  attach(scheduler: InvestScheduleService | undefined): void {
    for (const off of this.remove.values()) off();
    this.remove.clear();
    this.scheduler = scheduler;
    if (!scheduler) return;
    for (const row of this.db.prepare('SELECT id FROM plans WHERE next IS NOT NULL').all()) {
      this.sync(this.load(Number(row.id)));
    }
  }

  private load(id: number): Plan {
    const row = this.db.prepare('SELECT * FROM plans WHERE id=?').get(id)!;
    return {
      id, kind: row.kind as InsightKind, root: String(row.root), next: row.next as number | null,
      settings: settingsSchema.parse(JSON.parse(String(row.settings))), state: JSON.parse(String(row.state)),
      last: JSON.parse(String(row.last)) ?? undefined, history: JSON.parse(String(row.history)),
    };
  }

  private sync(plan: Plan): void {
    const { id, root, kind, settings } = plan;
    this.remove.get(id)?.();
    this.remove.delete(id);
    if (!this.scheduler || !settings.enabled) return;
    this.remove.set(id, this.scheduler.define({
      id: `dsh-invest-schedule.${kind}.${id}`, owner: 'dsh-invest-schedule', origin: 'plugin',
      title: titleOf(kind), scope: root ? { kind: 'workspace', root } : { kind: 'global' },
      cadence: kind === 'moves'
        ? { zh: `每 ${settings.every} 分钟`, en: `Every ${settings.every} min` }
        : { zh: `${settings.weekdays ? '周一至周五' : '每天'} ${settings.time}`, en: `${settings.weekdays ? 'Weekdays' : 'Daily'} ${settings.time}` },
      dueAt: () => {
        const next = this.db.prepare('SELECT next FROM plans WHERE id=?').get(id)?.next;
        return typeof next === 'number' ? next : undefined;
      },
      run: async ({ signal, cause, at, scheduledAt }) => {
        const current = this.load(id);
        if (cause !== 'manual') {
          // 一次原子领取，宿主重启后错过多次也只补最近一轮。
          const claimed = this.db.prepare('UPDATE plans SET next=? WHERE id=? AND next=?')
            .run(nextInsightAt(kind, current.settings, at), id, scheduledAt);
          if (!claimed.changes) return { ok: true };
        }
        await this.run(current, signal);
        return { ok: true };
      },
    }));
  }

  private async document(scope: WatchlistScope): Promise<WatchlistDocument> {
    const signal = AbortSignal.any([this.stop.signal, AbortSignal.timeout(5000)]);
    const result = await untilAbort(signal, () => this.options.lists.get(scope));
    if (!result.ok) throw new Error('watchlist-unavailable');
    return result.document;
  }

  async request(kind: InsightKind, scope: WatchlistScope, input: z.infer<typeof insightRequestSchema>): Promise<InsightView> {
    const document = await this.document(scope);
    const groups = document.groups.map(({ id, name }) => ({ id, name }));
    const root = rootOf(scope);
    if (input.action !== 'read') {
      this.db.prepare('INSERT OR IGNORE INTO plans(root,kind,settings) VALUES(?,?,?)')
        .run(root, kind, JSON.stringify({ ...DEFAULT_INSIGHTS, locale: input.locale }));
    }
    const id = Number(this.db.prepare('SELECT id FROM plans WHERE root=? AND kind=?').get(root, kind)?.id);
    if (input.settings) {
      if (this.busy.has(id)) throw new Error('busy');
      const settings = input.settings;
      if (settings.groupId && !groups.some((group) => group.id === settings.groupId)) throw new Error('group-missing');
      if (kind === 'moves' && (!Object.keys(settings.limits).length ||
        (settings.combine === 'all' && settings.limits.gain && settings.limits.loss))) throw new Error('invalid-rule');
      const old = this.load(id);
      const reset = old.settings.groupId !== settings.groupId || old.settings.combine !== settings.combine
        || METRICS.some((metric) => old.settings.limits[metric] !== settings.limits[metric]);
      this.db.prepare('UPDATE plans SET settings=?,next=?,state=? WHERE id=?')
        .run(JSON.stringify(settings), nextInsightAt(kind, settings, Date.now()), JSON.stringify(reset ? {} : old.state), id);
      this.sync(this.load(id));
    }
    if (input.action === 'run') await this.run(this.load(id), this.stop.signal, document);
    const plan = id ? this.load(id) : undefined;
    return {
      settings: plan?.settings ?? { ...DEFAULT_INSIGHTS, locale: input.locale },
      groups, next: plan?.next ?? undefined, scheduler: !!this.scheduler, model: this.options.model()?.model,
      history: plan?.history ?? [], last: plan?.last,
    };
  }

  private async collect(scope: WatchlistScope, settings: InsightSettings, document: WatchlistDocument, signal: AbortSignal): Promise<InsightRow[]> {
    if (settings.groupId && !document.groups.some((group) => group.id === settings.groupId)) throw new Error('group-missing');
    const members = document.items.filter((item) => !settings.groupId || item.groupId === settings.groupId);
    const unique = [...new Map(members.map((item) => [instrumentRefKey(item), item])).values()];
    const rows: InsightRow[] = [];
    const timed = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
    for (let i = 0; i < unique.length; i += 100) {
      const batch = unique.slice(i, i + 100);
      signal.throwIfAborted();
      const result = await untilAbort(timed, () => this.options.lists.getQuotes(scope,
        batch.map(({ venue, market, ticker }) => ({ venue, market, ticker })))).catch(() => undefined);
      const quotes = new Map((result?.ok ? result.quotes : []).map((q) => [q.key, q]));
      for (const item of batch) rows.push({ item, quote: quotes.get(instrumentRefKey(item)) });
    }
    return rows;
  }

  private async run(plan: Plan, parent: AbortSignal, document?: WatchlistDocument): Promise<void> {
    const { id, settings, kind, root } = plan;
    if (this.busy.has(id)) throw new Error('busy');
    this.busy.add(id);
    const signal = AbortSignal.any([parent, this.stop.signal, AbortSignal.timeout(55_000)]);
    try {
      const scope = scopeOf(root);
      const doc = document ?? await this.document(scope);
      const rows = await this.collect(scope, settings, doc, signal);
      signal.throwIfAborted();
      const at = Date.now();
      const result = kind === 'moves' ? scan(rows, settings, plan.state, at)
        : await brief(rows, scope, settings, at, this.options.reads(), this.options.llm(), this.options.model(), signal);
      signal.throwIfAborted();
      const name = doc.groups.find((group) => group.id === settings.groupId)?.name
        ?? (settings.locale === 'zh' ? '全部自选' : 'All symbols');
      const title = `${titleOf(kind)[settings.locale]} · ${name}`.slice(0, 200);
      const notify = kind === 'brief' || result.matched > 0;
      let delivered = false;
      const outbox = this.options.outbox();
      if (notify && outbox) {
        try {
          const prefix = result.aiUnavailable ? (settings.locale === 'zh' ? 'AI 摘要不可用，以下为原始数据。\n' : 'AI summary unavailable. Source data follows.\n') : '';
          outbox.push({ kind: 'system', source: 'dsh-invest-schedule', title, body: (prefix + result.body).slice(0, 2000) });
          delivered = true;
        } catch { /* 保留本地报告，页面标示未送达。 */ }
      }
      const last: InsightReport = { title, at, body: result.body, delivered, matched: result.matched,
        model: result.model, aiUnavailable: result.aiUnavailable };
      const history = notify ? [last, ...plan.history].slice(0, 30) : plan.history;
      this.db.prepare('UPDATE plans SET state=?,last=?,history=? WHERE id=?')
        .run(JSON.stringify(result.state ?? {}), JSON.stringify(last), JSON.stringify(history), id);
    } finally {
      this.busy.delete(id);
    }
  }
}
