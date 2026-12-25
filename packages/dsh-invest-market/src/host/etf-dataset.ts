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

function numericRows(data: Record<string, unknown> | undefined, field: string, day = 'date'): [string, number][] {
  const points: [string, number][] = [];
  if (!Array.isArray(data?.rows)) return points;
  for (const row of data.rows) {
    if (!isRecord(row)) continue;
    const date = row[day], value = row[field];
    if (isText(date) && /^\d{4}-\d{2}-\d{2}$/.test(date) && isNumber(value) && value > 0) points.push([date, value]);
  }
  return points;
}

/** 同一工作区共享计算进度。后台和首次读共用一个在途任务，页面退订不会取消后台回填。 */
class FlowReader {
  private refreshAt = 0;
  private dirty = false;
  private calculatedAt = 0;
  viewedAt = 0;
  lastRead = 0;
  get busy() { return !!this.running; }
  private retry = new Map<string, number>();
  private stale = true;
  private fallbackCalendar: string[] = [];
  last?: FlowPanel;
  more = true;
  private running?: Promise<FlowPanel>;

  constructor(readonly history: EtfHistory, private reads: InvestReadsService) {}

  read(ctx: Pick<DatasetReadContext, 'workspace' | 'signal'>) {
    this.lastRead = Date.now();
    return this.running ??= this.advance(ctx).finally(() => { this.running = undefined; });
  }

  private async advance({ workspace, signal }: Pick<DatasetReadContext, 'workspace' | 'signal'>): Promise<FlowPanel> {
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
        ...['sh000001', 'sz399006'].map(async (symbol) => {
          const data = await get('tencent:etf-history', { symbol });
          const points = numericRows(data, 'close');
          if (points.length) h.addSeries('i', symbol, points);
        }),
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
    const all = [...sh.rows, ...(h.sz?.sheet.rows ?? [])].filter((r) => themeOf(r.name) !== 'cash');
    const ready = (id: string) => (this.retry.get(id) ?? 0) <= now;
    const due = (id: string, ttl: number) => ready(id) && now - (h.fetched.get(id) ?? 0) >= ttl;
    const needsNav = (code: string) => code !== anchor && ready(code)
      && (!h.fetched.has('n:' + code) || due('n:' + code, 7 * dayMs)
        || (!h.nav.get(code)?.has(sh.date) && due('n:' + code, quarterHour)));
    const needsReports = (code: string) => this.reads.hasDataset('eastmoney:fund-units') && due('r:' + code, 7 * dayMs);
    const needsRates = (code: string) => this.reads.hasDataset('tencent:etf-history') && due('e:' + code, dayMs);
    // 两市交替补历史，优先资产规模大且有披露的基金。
    const ranked = (sz: boolean) => all.filter(({ code }) => code.startsWith('15') === sz
      && (needsNav(code) || (sz && (needsReports(code) || needsRates(code)))))
      .sort((a, b) => b.shares10k * (h.nav.get(b.code)?.get(sh.date) ?? 1) - a.shares10k * (h.nav.get(a.code)?.get(sh.date) ?? 1));
    const left = ranked(false);
    const right = ranked(true);
    const funds = Array.from({ length: 5 }, (_, i) => [right[i], left[i]]).flat();
    const backfill = async (code: string) => {
      const jobs: Promise<unknown>[] = [];
      if (needsNav(code)) {
        const previous = h.fetched.get('n:' + code);
        const full = !previous || now - previous >= 15 * dayMs || (code.startsWith('15') && !h.reports.has(code));
        jobs.push(fetchNav(code, full ? 1500 : 20).then((ok) => { if (ok) changed = true; }));
      }
      if (code.startsWith('15')) {
        if (needsReports(code)) jobs.push(get('eastmoney:fund-units', { ticker: code }).then((data) => {
          const points = numericRows(data, 'shares');
          if (points.length) { h.addSeries('r', code, points); changed = true; }
          else this.retry.set('r:' + code, now + quarterHour);
        }));
        if (needsRates(code)) jobs.push(get('tencent:etf-history', { symbol: 'sz' + code }).then((data) => {
          const points = numericRows(data, 'estimatedShares', 'asOf');
          if (points.length || (Array.isArray(data?.rows) && !data.rows.length)) {
            h.addSeries('e', code, points);
            changed ||= points.length > 0;
          }
          else this.retry.set('e:' + code, now + quarterHour);
        }));
      }
      await Promise.all(jobs);
    };
    this.more = missing.length > 0 || left.length > 0 || right.length > 0;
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
        for (const item of funds) {
          if (Date.now() >= until) break;
          if (item) await backfill(item.code);
        }
      })(),
    ]);
    // 无人查看时继续写入每批源数据，合并昂贵的全量重算。日期变化与最后一批即时发布。
    this.dirty ||= changed;
    const cadence = now - this.viewedAt < 60000 ? 5000 : 30000;
    if (!this.last || sh.date !== this.last.date || (this.dirty && (!this.more || now - this.calculatedAt >= cadence))) {
      this.calculatedAt = now;
      this.dirty = false;
      this.last = calculate(sh, h.sz, h.shares, h.nav, schedule, this.stale, h);
      this.last.navLoaded = all.filter((row) => h.fetched.has('n:' + row.code)).length;
    }
    return this.last;
  }
}

export function flowDataset(reads: InvestReadsService, home?: string, warn: (message: string) => void = () => {}) {
  const workspaces = new Map<string, FlowReader>();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = false;
  function reader(key: string) {
    let instance = workspaces.get(key);
    if (!instance) {
      instance = new FlowReader(new EtfHistory(home, key, warn), reads);
      workspaces.set(key, instance);
    }
    return instance;
  }
  const provider: DatasetProvider = {
    id: FLOW_SOURCE, plugin: 'dsh-invest-market',
    title: { zh: 'ETF 资金流向', en: 'ETF flows' },
    minIntervalMs: 5000, cacheTtlMs: 5000, readTimeoutMs: 30000, maxBytes: 1024 * 1024,
    async read(ctx) {
      const key = ctx.workspace ?? '';
      const instance = reader(key);
      if (!started) return instance.read(ctx);
      instance.viewedAt = Date.now();
      return instance.last ?? instance.read({ workspace: ctx.workspace, signal: controller.signal });
    },
  };
  function start(paths: () => string[] = () => []) {
    if (started) return;
    started = true;
    let cursor = 0;
    const schedule = (ms: number) => {
      if (controller.signal.aborted) return;
      timer = setTimeout(() => { void tick(); }, ms);
      timer.unref?.();
    };
    const tick = async () => {
      let delay = 60000;
      try {
        if (!reads.hasDataset('sse:etf-shares')) { delay = 5000; return; }
        const requested = [...workspaces].filter(([, instance]) => Date.now() - instance.viewedAt < quarterHour);
        const keys = [...new Set([...paths(), ...requested.map(([key]) => key)])];
        if (!keys.length) keys.push('');
        const key = keys[cursor++ % keys.length]!;
        for (const [id, old] of workspaces) {
          if (id !== key && !old.busy && Date.now() - old.lastRead > quarterHour) {
            old.history.close();
            workspaces.delete(id);
          }
        }
        const instance = reader(key);
        await instance.read({ workspace: key || undefined, signal: controller.signal });
        if (instance.more || keys.some((id) => workspaces.get(id)?.more !== false)) delay = 1500;
      } catch {
        if (!controller.signal.aborted) warn('ETF 后台更新暂不可用，将自动重试。');
      } finally { schedule(delay); }
    };
    schedule(1200);
  }
  return { provider, start, close() {
    controller.abort();
    clearTimeout(timer);
    for (const instance of workspaces.values()) instance.history.close();
    workspaces.clear();
  } };
}
