import { realpathSync } from 'node:fs';
import { basename, isAbsolute } from 'node:path';
import type { DatasetProvider, InvestReadsService, InvestScheduleService, ScheduleRunView, ScheduleChild } from 'dsh-invest';
import { FLOW_SOURCE, themeOf, type FlowPanel } from '../shared/etf-flow.ts';
import { CALENDAR_SOURCES, validateShares, type Shares } from '../shared/etf-scenes.ts';
import { isNumber, isRecord, isText } from '../shared/scene-validate.ts';
import { alignQuotes, calculate, plan, shift } from './etf-calculate.ts';
import { disclosureAt, nextDisclosure } from './etf-schedule.ts';
import { shenzhenHistory, SZ_HISTORY } from './etf-shenzhen.ts';
import { EtfHistory } from './etf-history.ts';

// 首次启动时浏览器可能尚未初始化默认工作区。与核心的无会话解析一致，
// 将 headless 显式路径和稍后注册的符号链接路径映射到同一份缓存。
function workspaceKey(path?: string) {
  const configured = process.env.DSH_INVEST_WORKSPACE;
  const root = path || (configured && isAbsolute(configured) ? configured : process.cwd());
  if (!isAbsolute(root)) return root;
  try { return realpathSync.native(root); } catch { return root; }
}

const anchor = '510300';
const dayMs = 86400000;
type DatasetReads = Pick<InvestReadsService, 'dataset' | 'hasDataset'>;
type Quote = Shares['rows'][number] & { quoteDate: string; exchange: string; previousNav?: number };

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

/** 一次任务生成有限的缺口清单，按 provider 的出站配额逐个消耗。每个成功项立即落盘。 */
class FlowReader {
  readonly listeners = new Set<(value: FlowPanel) => void>();
  last?: FlowPanel;
  private lastPublished = 0;

  constructor(readonly history: EtfHistory, private reads: DatasetReads) {}

  private calendar() {
    return [...(this.history.nav.get(anchor)?.keys() ?? [])]
      .filter((date) => ![0, 6].includes(new Date(date).getUTCDay())).sort();
  }

  private publish(schedule: ReturnType<typeof plan>, stale: boolean, updating = false) {
    const h = this.history;
    if (!h.sh) return;
    const panel = calculate(h.sh, h.sz, h.shares, h.nav, schedule, stale, h);
    panel.updating = updating;
    panel.szLoaded = schedule.targets.filter((date) => h.szShares.has(date)).length;
    panel.navLoaded = panel.rows.filter((r) => themeOf(r.name) !== 'cash' && h.fetched.has('n:' + r.code)).length;
    this.last = panel;
    this.lastPublished = Date.now();
    for (const emit of this.listeners) emit(panel);
  }

  snapshot() {
    if (!this.last && this.history.sh) {
      const end = this.history.sh.date;
      this.publish(plan([...new Set([...this.calendar(), end])].sort(), end), !this.history.completed);
    }
    return this.last;
  }

  async update(workspace: string | undefined, signal: AbortSignal, publication: number, manual: boolean) {
    const h = this.history;
    const hasHistory = this.reads.hasDataset(SZ_HISTORY);
    const now = Date.now();
    const blocked = new Set<string>();
    let incomplete = false;
    const today = new Date(now + 28800000).toISOString().slice(0, 10);
    const get = async (id: string, params: Record<string, unknown>, timeout = 8000) => {
      signal.throwIfAborted();
      if (!this.reads.hasDataset(id) || blocked.has(id)) return;
      const result = await this.reads.dataset(id, params, {
        workspace, signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
      }).catch(() => undefined);
      signal.throwIfAborted();
      if (!result) return;
      if (!result.ok && result.code === 'rate-limited') blocked.add(id);
      if (!result.ok && result.code === 'not-covered') {
        if (id === 'eastmoney:fund-units') return { rows: [] };
        if (id === SZ_HISTORY) return { days: {}, names: {} };
      }
      return result.ok && !result.stale && isRecord(result.data) ? result.data : undefined;
    };
    if (!manual && h.completed >= publication && h.sh) {
      // 旧版本的完成记录只覆盖沪市截面。已有净值和日历时单独补深市，不重跑其它取数。
      if (!hasHistory) return true;
      const schedule = plan([...new Set([...this.calendar(), h.sh.date])].sort(), h.sh.date);
      if (schedule.targets.every((d) => h.szShares.has(d))) return true;
      const load = shenzhenHistory(h, get, h.sh.date);
      const complete = await load(schedule.targets, () => {
        if (this.listeners.size && Date.now() - this.lastPublished >= 5000) this.publish(schedule, false, true);
      });
      this.publish(schedule, !complete);
      return complete;
    }
    const fetchNav = async (ticker: string, days: number) => {
      const primary = await get('eastmoney:fund-net-value', { ticker, days });
      const data = primary ?? await get('lixinger:fund-net-value', { ticker, days: Math.min(250, days) });
      const rows: [string, number][] = [];
      if (Array.isArray(data?.rows)) {
        for (const item of data.rows) {
          if (isRecord(item) && isText(item.date) && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
            && item.date <= today && isNumber(item.netValue) && item.netValue > 0) rows.push([item.date, item.netValue]);
        }
      }
      if (rows.length) {
        h.addNav(ticker, rows, days > 20 && primary ? numericRows(primary, 'splitFactor') : undefined);
        if (days <= 20 && h.needsSplits(ticker)) await fetchNav(ticker, 1500);
      } else incomplete = true;
      return rows.length > 0;
    };
    const fetchDay = async (date: string) => {
      const data = await get('sse:etf-shares', { date });
      return data?.date === date && validateShares(data) === true && Array.isArray(data.rows) && data.rows.length
        ? { date, rows: data.rows } as Shares : undefined;
    };
    const [fresh, quotes] = await Promise.all([
      fetchNav(anchor, 1500),
      get('tencent:etf-shares', {}, 18000),
      ...['sh000001', 'sz399006'].map(async (symbol) => {
        const data = await get('tencent:etf-history', { symbol });
        const points = numericRows(data, 'close');
        if (points.length) h.addSeries('i', symbol, points);
      }),
    ]);
    const dates = this.calendar();
    // 当天收盘后部分基金会先更新净值，此时跨市场份额仍以 T-1 为准。
    const candidates = dates.length ? dates.filter((date) => date < today).slice(-4).reverse() :
      Array.from({ length: 7 }, (_, i) => shift(today, -i - 1)).filter((d) => ![0, 6].includes(new Date(d).getUTCDay()));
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
      && isText(r.name) && (r.exchange === 'szse' || r.exchange === 'sse') && isText(r.quoteDate) && isNumber(r.shares10k) && r.shares10k > 0) : [];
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
    const loadShenzhen = shenzhenHistory(h, get, sh.date);
    if (hasHistory) await loadShenzhen([sh.date]);
    const official = h.szShares.has(sh.date) ? undefined : await get('szse:etf-shares', { date: 'latest' }, 18000);
    const sz = official && validateShares(official) === true && Array.isArray(official.rows) && official.rows.length
      ? official as unknown as Shares : undefined;
    if (sz && sz.date <= sh.date && (!h.sz || sz.date >= h.sz.sheet.date)) h.addShares(sz, 'szse');
    if (aligned && h.sz?.sheet.date !== sh.date) h.addShares(aligned, 'tencent');
    const stale = !fresh || !found || sh.date !== h.sz?.sheet.date || (dates.length > 0 && sh.date !== candidates[0]);
    // 没有净值日历时，退回已验证的交易所开市日，保留份额比较。
    if (!dates.length) {
      const months = new Set([sh.date.slice(0, 7), shift(sh.date, -10).slice(0, 7)]);
      for (const month of months) {
        for (const source of CALENDAR_SOURCES) {
          const data = await get(source, { month }, 3000);
          if (!Array.isArray(data?.days)) continue;
          const open = data.days.flatMap(day => isRecord(day) && day.isOpen === true
            && isText(day.date) && day.date.startsWith(month + '-') && day.date < sh.date ? [day.date] : []);
          if (!open.length) continue;
          dates.push(...open);
          break;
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
    }
    if (!dates.includes(sh.date)) dates.push(sh.date);
    const schedule = plan(dates.sort(), sh.date);
    const missing = schedule.targets.filter((d) => !h.shares.has(d));
    const szCodes = new Set(h.sz?.sheet.rows.map(row => row.code));
    const all = [...sh.rows, ...(h.sz?.sheet.rows ?? [])].filter((r) => themeOf(r.name) !== 'cash');
    const due = (id: string) => (h.fetched.get(id) ?? 0) < publication;
    const ranked = (sz: boolean) => all.filter(({ code }) => szCodes.has(code) === sz)
      .sort((a, b) => b.shares10k * (h.nav.get(b.code)?.get(sh.date) ?? 1) - a.shares10k * (h.nav.get(a.code)?.get(sh.date) ?? 1));
    const left = ranked(false), right = ranked(true);
    const funds = Array.from({ length: Math.max(left.length, right.length) }, (_, i) => [right[i], left[i]]).flat();
    // 历史日表补完后再决定是否需要逐只查备用来源，避免最新一天尚未发布就重读五年换手率。
    const fallback = async () => {
      const gaps = new Set(schedule.targets.filter(d => d < sh.date && !h.szShares.has(d)));
      if (!gaps.size) return;
      const prior = schedule.since[0] ?? '';
      const previous = h.szShares.get(prior) ?? h.shares.get(prior);
      const quarters = new Map([...schedule.quarters].filter(([, day]) => gaps.has(day)));
      for (const { code } of right) {
        signal.throwIfAborted();
        const jobs: Promise<unknown>[] = [];
        if (quarters.size && this.reads.hasDataset('eastmoney:fund-units')
          && (!h.fetched.has('r:' + code) || (due('r:' + code) && h.missingQuarter(code, quarters, sh.date)))) {
          jobs.push(get('eastmoney:fund-units', { ticker: code }).then((data) => {
            if (Array.isArray(data?.rows)) h.addSeries('r', code, numericRows(data, 'shares'));
            else incomplete = true;
          }));
        }
        if (this.reads.hasDataset('tencent:etf-history')
          && (!h.estimates.has(code) || (!previous?.has(code) && due('e:' + code)))) {
          jobs.push(get('tencent:etf-history', { symbol: 'sz' + code }).then((data) => {
            if (Array.isArray(data?.rows)) h.addSeries('e', code, numericRows(data, 'estimatedShares', 'asOf'));
            else incomplete = true;
          }));
        }
        if (jobs.length) { await Promise.all(jobs); changed(); }
      }
    };
    this.publish(schedule, stale, true);
    // 只在写入后通知订阅者，不设刷新计时器。无订阅者时在完成时统一计算。
    const changed = () => {
      if (this.listeners.size && Date.now() - this.lastPublished >= 5000) this.publish(schedule, stale, true);
    };
    await Promise.all([
      (async () => {
        if (hasHistory) {
          if (await loadShenzhen(schedule.targets, changed)) return;
          incomplete = true;
        }
        await fallback();
      })(),
      (async () => {
        for (const date of missing) {
          signal.throwIfAborted();
          const sheet = await fetchDay(date);
          if (sheet) { h.addShares(sheet); changed(); }
          else incomplete = true;
        }
      })(),
      (async () => {
        for (const item of funds) {
          signal.throwIfAborted();
          if (!item || item.code === anchor) continue;
          const previous = h.fetched.get('n:' + item.code);
          const splits = h.needsSplits(item.code);
          if (previous && !splits && (h.nav.get(item.code)?.has(sh.date) || previous >= publication)) continue;
          const full = !previous || now - previous >= 15 * dayMs || splits;
          await fetchNav(item.code, full ? 1500 : 20);
          changed();
        }
      })(),
    ]);
    signal.throwIfAborted();
    const complete = !stale && !incomplete;
    if (complete) h.complete(publication);
    this.publish(schedule, !complete);
    return complete;
  }
}

export function flowDataset(reads: DatasetReads, home?: string, warn: (message: string) => void = () => {}) {
  const workspaces = new Map<string, FlowReader>();
  let detach: (() => void) | undefined;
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
    title: { zh: 'ETF 资金流向', en: 'ETF flows' }, maxBytes: 1024 * 1024,
    async read(ctx) {
      const current = reader(workspaceKey(ctx.workspace)).snapshot();
      if (!current) throw new Error('ETF 资金流正在准备首个截面。');
      return current;
    },
    subscribe(ctx, emit) {
      const instance = reader(workspaceKey(ctx.workspace));
      const current = instance.snapshot();
      if (current) emit(current);
      instance.listeners.add(emit);
      return { stop: () => { instance.listeners.delete(emit); } };
    },
  };
  function start(scheduler: InvestScheduleService, paths: () => string[], holidays: () => readonly string[] = () => []) {
    detach?.();
    // 启动只挂一次到期，留给同一批动态加载的 provider 完成注册。
    let next = Date.now() + 8000;
    let last: ScheduleRunView | undefined;
    let paused = false;
    let active: AbortController | undefined;
    const remove = scheduler.define({
      id: 'market:etf-flow', owner: 'dsh-invest-market', origin: 'plugin',
      title: { zh: '沪深 ETF 资金流更新', en: 'Shanghai & Shenzhen ETF flows' },
      cadence: { zh: '交易日 10:00（上海）更新上一交易日，首次补齐历史', en: 'Trading days at 10:00 Shanghai time, prior session plus missing history' },
      timeoutMs: 4 * 60 * 60 * 1000,
      dueAt: () => paused || active ? undefined : next,
      status: () => paused ? 'paused' : last?.ok === false ? 'error' : 'active',
      lastRun: () => last,
      children: () => {
        const children: ScheduleChild[] = [];
        for (const [key, { history: h, last: panel }] of workspaces) {
          if (!h.sh) continue;
          const name = basename(key);
          const dates = h.shares.size, szDates = h.szShares.size;
          const funds = [...h.fetched.keys()].filter((id) => id.startsWith('n:')).length;
          children.push({
            id: String(children.length),
            title: { zh: name || '默认工作区', en: name || 'Default workspace' },
            status: paused ? 'paused' : panel?.stale && !panel.updating ? 'error' : 'active',
            detail: {
              zh: h.sh.date + ' · 沪市份额 ' + dates + ' 日 · 深市日表 ' + szDates + ' 日 · 净值 ' + funds + ' 只',
              en: h.sh.date + ' · ' + dates + ' SSE dates · ' + szDates + ' SZSE dates · NAV for ' + funds + ' funds',
            },
          });
        }
        return children;
      },
      async pause() { paused = true; active?.abort(); },
      async resume() { paused = false; next = Date.now(); },
      async run({ signal, at, cause }) {
        if (!reads.hasDataset('sse:etf-shares')) return { ok: false, code: 'not-configured', error: '尚未加载沪市 ETF 份额数据源。' };
        const keys = new Set(paths().map(workspaceKey));
        for (const [id, old] of workspaces) {
          if (old.listeners.size) keys.add(id);
          if (!keys.has(id)) { old.history.close(); workspaces.delete(id); }
        }
        if (!keys.size) keys.add(workspaceKey());
        active = new AbortController();
        const cancel = AbortSignal.any([signal, active.signal]);
        try {
          const publication = disclosureAt(at, holidays());
          let failed = 0;
          for (const key of keys) {
            cancel.throwIfAborted();
            const instance = reader(key);
            try {
              if (!await instance.update(key, cancel, publication, cause === 'manual')) failed++;
            } catch {
              if (instance.last) {
                instance.last = { ...instance.last, stale: true, updating: false };
                for (const emit of instance.listeners) emit(instance.last);
              }
              cancel.throwIfAborted();
              failed++;
            }
          }
          return failed ? { ok: false, code: 'incomplete', error: failed + ' 个工作区的 ETF 数据未全部更新，已保留进度。' } : { ok: true };
        } finally { active = undefined; }
      },
      onSettled({ at, outcome }) {
        last = { at: new Date(at).toISOString(), durationMs: Date.now() - at, ok: outcome.ok, error: outcome.error ?? outcome.code };
        next = nextDisclosure(at, holidays());
      },
    });
    const stop = () => {
      if (detach !== stop) return;
      detach = undefined;
      active?.abort();
      remove();
    };
    detach = stop;
    return stop;
  }
  return { provider, start, close() {
    detach?.();
    for (const instance of workspaces.values()) instance.history.close();
    workspaces.clear();
  } };
}
