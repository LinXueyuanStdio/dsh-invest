import type { DatasetProvider, DatasetReadContext, InvestReadsService } from 'dsh-invest';
import { FLOW_SOURCE, themeOf, type FlowPanel } from '../shared/etf-flow.ts';
import { validateShares, type Shares } from '../shared/etf-scenes.ts';
import { isNumber, isRecord, isText } from '../shared/scene-validate.ts';
import { alignQuotes, calculate, plan, shift } from './etf-calculate.ts';
import { EtfHistory } from './etf-history.ts';

const anchor = '510300';
const quarterHour = 900000;
const dayMs = 86400000;
type Quote = Shares['rows'][number] & { quoteDate: string; previousNav?: number };

/** 同一个工作区所有订阅共用同一进度。只有核心读 dataset 时推进，不起常驻轮询。 */
class FlowReader {
  private refreshAt = 0;
  lastRead = 0;
  get busy() { return !!this.running; }
  private retry = new Map<string, number>();
  private stale = true;
  private fallbackCalendar: string[] = [];
  private last?: FlowPanel;
  private running?: Promise<FlowPanel>;

  constructor(readonly history: EtfHistory, private reads: InvestReadsService) {}

  read(ctx: DatasetReadContext) {
    this.lastRead = Date.now();
    return this.running ??= this.advance(ctx).finally(() => { this.running = undefined; });
  }

  private async advance({ workspace, signal }: DatasetReadContext): Promise<FlowPanel> {
    const h = this.history;
    const now = Date.now();
    const today = new Date(now + 28800000).toISOString().slice(0, 10);
    const get = async (id: string, params: Record<string, unknown>, timeout = 8000) => {
      signal.throwIfAborted();
      if (!this.reads.hasDataset(id) || (this.retry.get(id) ?? 0) > now) return;
      const result = await this.reads.dataset(id, params, { workspace, signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]) });
      signal.throwIfAborted();
      if (!result.ok && result.code === 'rate-limited') this.retry.set(id, now + quarterHour);
      return result.ok && !result.stale && isRecord(result.data) ? result.data : undefined;
    };
    const fetchNav = async (ticker: string, days: number) => {
      const data = await get('eastmoney:fund-net-value', { ticker, days })
        ?? await get('lixinger:fund-net-value', { ticker, days: Math.min(250, days) });
      const rows: [string, number][] = [];
      if (Array.isArray(data?.rows)) {
        for (const item of data.rows) {
          if (isRecord(item) && isText(item.date) && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
            && item.date <= today && isNumber(item.netValue) && item.netValue > 0) rows.push([item.date, item.netValue]);
        }
      }
      if (rows.length) h.addNav(ticker, rows);
      else this.retry.set(ticker, now + quarterHour);
      return rows.length > 0;
    };
    const fetchDay = async (date: string) => {
      const data = await get('sse:etf-shares', { date });
      return data?.date === date && validateShares(data) === true && Array.isArray(data.rows) && data.rows.length
        ? { date, rows: data.rows } as Shares : undefined;
    };
    // 基金也会在非交易日披露年末净值，不能把周末排进交易日序列。
    const calendar = () => [...(h.nav.get(anchor)?.keys() ?? [])]
      .filter((date) => ![0, 6].includes(new Date(date).getUTCDay())).sort();
    let changed = false;
    if (now >= this.refreshAt) {
      const [fresh, official, quotes] = await Promise.all([
        fetchNav(anchor, 1500),
        get('szse:etf-shares', { date: 'latest' }, 18000),
        get('tencent:etf-shares', {}, 18000),
      ]);
      const dates = calendar();
      const candidates = dates.length ? dates.slice(-4).reverse() :
        Array.from({ length: 7 }, (_, i) => shift(today, -i)).filter((d) => ![0, 6].includes(new Date(d).getUTCDay()));
      let found = false;
      for (const day of candidates) {
        if (h.sh && day < h.sh.date) break;
        const sheet = await fetchDay(day);
        if (!sheet) continue;
        h.addShares(sheet, 'sh');
        found = true;
        break;
      }
      const sh = h.sh;
      if (!sh) throw new Error('没有可用的沪市 ETF 份额截面。');
      const rows: Quote[] = Array.isArray(quotes?.rows) ? quotes.rows.filter((r) => isRecord(r) && isText(r.code)
        && isText(r.name) && isText(r.quoteDate) && isNumber(r.shares10k) && r.shares10k > 0) : [];
      const aligned = alignQuotes(sh, rows);
      if (aligned) {
        const quoteDay = rows.find((r) => r.code === anchor)?.quoteDate;
        const check = rows.find((r) => r.code === anchor)?.previousNav;
        // 同一批行情里，净值和份额分别校时。绝不把盘中 IOPV 当成已披露净值。
        if (quoteDay && quoteDay > sh.date && check && check === h.nav.get(anchor)?.get(sh.date)) {
          h.addQuotes(sh.date, rows.flatMap((r): [string, number][] =>
            r.quoteDate === quoteDay && isNumber(r.previousNav) && r.previousNav > 0 ? [[r.code, r.previousNav]] : []));
        }
      }
      const sz = official && validateShares(official) === true && Array.isArray(official.rows) && official.rows.length
        ? official as unknown as Shares : undefined;
      if (sz && sz.date <= sh.date && (!h.sz || sz.date >= h.sz.sheet.date)) h.addShares(sz, 'szse');
      if (aligned && h.sz?.sheet.date !== sh.date) h.addShares(aligned, 'tencent');
      this.stale = !fresh || !found;
      this.refreshAt = now + (this.stale || sh.date !== h.sz?.sheet.date ? 60000 : quarterHour);
      changed = true;
    }
    const sh = h.sh!;
    const dates = calendar();
    // 没有净值日历时，退回已验证的交易所开市日，保留份额比较。
    if (!dates.length && changed) {
      const months = new Set([sh.date.slice(0, 7), shift(sh.date, -10).slice(0, 7)]);
      for (const month of months) {
        const data = await get('szse:trading-calendar', { month }, 3000);
        if (Array.isArray(data?.days)) {
          for (const day of data.days) {
            if (isRecord(day) && day.isOpen === true && isText(day.date) && day.date < sh.date) dates.push(day.date);
          }
        }
      }
      if (!dates.length) {
        for (let i = 1; i <= 7; i++) {
          const day = shift(sh.date, -i);
          if ([0, 6].includes(new Date(day).getUTCDay())) continue;
          const sheet = await fetchDay(day);
          if (sheet) { h.addShares(sheet); dates.push(day); break; }
        }
      }
      this.fallbackCalendar = dates.slice();
    }
    if (!dates.length) dates.push(...this.fallbackCalendar);
    if (!dates.includes(sh.date)) dates.push(sh.date);
    const schedule = plan(dates.sort(), sh.date);
    const missing = schedule.targets.filter((d) => !h.shares.has(d) && (this.retry.get(d) ?? 0) <= now);
    const funds = [...sh.rows, ...(h.sz?.sheet.rows ?? [])].filter(({ code, name }) =>
      code !== anchor && themeOf(name) !== 'cash' && (this.retry.get(code) ?? 0) <= now
      && !(code.startsWith('15') && h.nav.get(code)?.has(sh.date))
      && (!h.fetched.has('n:' + code) || (!h.nav.get(code)?.has(sh.date) && now - h.fetched.get('n:' + code)! >= quarterHour)))
      .sort((a, b) => Number(a.code.startsWith('15')) - Number(b.code.startsWith('15')) || b.shares10k - a.shares10k);
    // 两条串行队列分别服从各自 provider 的节流；退订后不再启动下一次读取。
    const until = Date.now() + (this.last ? 4000 : 1600);
    await Promise.all([
      (async () => {
        for (const date of missing.slice(0, 12)) {
          if (Date.now() >= until) break;
          const sheet = await fetchDay(date);
          if (sheet) { h.addShares(sheet); changed = true; }
          else this.retry.set(date, now + quarterHour);
        }
      })(),
      (async () => {
        for (const { code } of funds.slice(0, 10)) {
          if (Date.now() >= until) break;
          const previous = h.fetched.get('n:' + code);
          const days = code.startsWith('15') || (previous && now - previous < 15 * dayMs) ? 20 : 1500;
          if (await fetchNav(code, days)) changed = true;
          else if (this.retry.has('eastmoney:fund-net-value')) break;
        }
      })(),
    ]);
    if (changed || !this.last) {
      this.last = calculate(sh, h.sz, h.shares, h.nav, schedule, this.stale);
      this.last.navLoaded = sh.rows.filter((row) => h.fetched.has('n:' + row.code) && themeOf(row.name) !== 'cash').length;
    }
    return this.last;
  }
}

export function flowDataset(reads: InvestReadsService, home?: string, warn: (message: string) => void = () => {}) {
  const workspaces = new Map<string, FlowReader>();
  const provider: DatasetProvider = {
    id: FLOW_SOURCE, plugin: 'dsh-invest-market',
    title: { zh: 'ETF 资金流向', en: 'ETF flows' },
    minIntervalMs: 5000, cacheTtlMs: 5000, readTimeoutMs: 30000,
    async read(ctx) {
      const key = ctx.workspace ?? '';
      for (const [other, instance] of workspaces) {
        if (key !== other && !instance.busy && Date.now() - instance.lastRead > quarterHour) {
          instance.history.close();
          workspaces.delete(other);
        }
      }
      let reader = workspaces.get(key);
      if (!reader) {
        reader = new FlowReader(new EtfHistory(home, key, warn), reads);
        workspaces.set(key, reader);
      }
      return reader.read(ctx);
    },
  };
  return { provider, close() {
    for (const reader of workspaces.values()) reader.history.close();
    workspaces.clear();
  } };
}
