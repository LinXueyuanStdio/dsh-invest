import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Shares } from '../shared/etf-scenes.ts';
import type { History, Shenzhen } from './etf-calculate.ts';

/** dataset 快照只保留最后一帧。另存计算用的按日份额、净值、季报、推算份额和对照价格，
 * 不保存上游响应或凭据。工作区隔离，缓存不可写时继续在内存计算。 */
export class EtfHistory {
  readonly shares: History = new Map();
  readonly nav: History = new Map();
  readonly reports: History = new Map();
  readonly estimates: History = new Map();
  readonly indices: History = new Map();
  readonly fetched = new Map<string, number>();
  sh?: Shares;
  sz?: Shenzhen;
  private db?: DatabaseSync;

  constructor(home: string | undefined, private workspace: string, private warn: (message: string) => void) {
    if (!home) return;
    try {
      const dir = join(home, 'invest', 'cache');
      mkdirSync(dir, { recursive: true });
      this.db = new DatabaseSync(join(dir, 'etf-flow.sqlite'));
      this.db.exec('CREATE TABLE IF NOT EXISTS points (workspace TEXT, id TEXT, updated INTEGER, data TEXT, PRIMARY KEY(workspace,id))');
      this.db.prepare('DELETE FROM points WHERE updated < ?').run(Date.now() - 6 * 366 * 86400000);
      const query = this.db.prepare('SELECT id, updated, data FROM points WHERE workspace=? ORDER BY id');
      for (const row of query.iterate(workspace)) {
        const id = String(row.id);
        try {
          const value = JSON.parse(String(row.data));
          if (id === 'sh') this.sh = value;
          if (id === 'sz') this.sz = value;
          if (id.startsWith('d:')) this.shares.set(id.slice(2), new Map(value));
          if (id.startsWith('n:')) this.nav.set(id.slice(2), new Map(value));
          if (id.startsWith('r:')) this.reports.set(id.slice(2), new Map(value));
          if (id.startsWith('e:')) this.estimates.set(id.slice(2), new Map(value));
          if (id.startsWith('i:')) this.indices.set(id.slice(2), new Map(value));
          if (id.startsWith('q:')) this.quoteNav(id.slice(2), value);
          this.fetched.set(id, Number(row.updated));
        } catch { /* 坏行留给下次读取回填。 */ }
      }
    } catch {
      this.disable();
    }
  }

  private disable() {
    this.close();
    this.warn('ETF 历史索引不可用，本次在内存计算。');
  }

  private save(id: string, data: unknown) {
    const now = Date.now();
    this.fetched.set(id, now);
    try {
      this.db?.prepare('INSERT OR REPLACE INTO points VALUES(?,?,?,?)').run(this.workspace, id, now, JSON.stringify(data));
    } catch {
      this.disable();
    }
  }

  private quoteNav(day: string, values: [string, number][]) {
    for (const [code, price] of values) {
      const prices = this.nav.get(code) ?? new Map<string, number>();
      if (!prices.has(day)) prices.set(day, price);
      this.nav.set(code, prices);
    }
  }

  addSeries(kind: 'i' | 'e' | 'r', code: string, rows: [string, number][]) {
    const target = kind === 'i' ? this.indices : kind === 'e' ? this.estimates : this.reports;
    // 增量响应不覆盖更早的有效缓存，长期运行时只留六年。
    const values = target.get(code) ?? new Map<string, number>();
    for (const [date, value] of rows) values.set(date, value);
    this.prune(values);
    target.set(code, values);
    this.save(kind + ':' + code, [...values]);
  }

  addQuotes(day: string, values: [string, number][]) {
    this.quoteNav(day, values);
    this.save('q:' + day, values);
  }

  private prune(values: Map<string, number>) {
    const since = new Date(Date.now() - 6 * 366 * 86400000).toISOString().slice(0, 10);
    for (const date of values.keys()) if (date < since) values.delete(date);
  }

  addNav(code: string, rows: [string, number][]) {
    const values = this.nav.get(code) ?? new Map<string, number>();
    for (const [day, price] of rows) values.set(day, price);
    this.prune(values);
    this.nav.set(code, values);
    this.save('n:' + code, [...values]);
  }

  addShares(sheet: Shares, latest?: 'sh' | 'szse' | 'tencent') {
    const values = this.shares.get(sheet.date) ?? new Map<string, number>();
    for (const row of sheet.rows) values.set(row.code, row.shares10k / 10000);
    this.shares.set(sheet.date, values);
    this.save('d:' + sheet.date, [...values]);
    if (latest === 'sh') {
      this.sh = sheet;
      this.save('sh', sheet);
    } else if (latest) {
      this.sz = { sheet, source: latest };
      this.save('sz', this.sz);
    }
  }

  close() {
    this.db?.close();
    this.db = undefined;
  }
}
