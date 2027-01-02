import type { DatasetProvider, InvestReadsService } from 'dsh-invest';
import { GLOBAL, CROSS_BORDER, type CrossFund } from '../shared/global-scenes.ts';
import { isRecord, isNumber, isText } from '../shared/scene-validate.ts';
import { validateShares, type Shares } from '../shared/etf-scenes.ts';

// 仅拉五只跨境基金的披露，不等全市场五年历史回填。净值与份额按同一披露日匹配。
export function crossBorderDataset(reads: InvestReadsService, plugin: string): DatasetProvider {
  return {
    id: GLOBAL.funds, plugin,
    title: { zh: '跨境 ETF 净值与申赎', en: 'Cross-border ETF NAV and flows' },
    minIntervalMs: 900000, cacheTtlMs: 900000,
    async read({ signal, workspace }) {
      const prices = new Map<string, Map<string, number>>();
      const pending = new Map<string, Promise<Shares | undefined>>();
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(16000)]);
      const blocked = new Set<string>();
      async function get(id: string, params: Record<string, unknown>) {
        if (deadline.aborted || blocked.has(id) || !reads.hasDataset(id)) return;
        const result = await reads.dataset(id, params, { workspace, signal: deadline }).catch(() => undefined);
        signal.throwIfAborted();
        if (result && !result.ok && result.code === 'rate-limited') blocked.add(id);
        if (result?.ok && !result.stale && isRecord(result.data)) return result.data;
      }
      async function shares(code: string, date: string) {
        if (!pending.has(date)) pending.set(date, get('sse:etf-shares', { date }).then(sheet =>
          sheet?.date === date && validateShares(sheet) === true ? sheet as unknown as Shares : undefined));
        const sheet = await pending.get(date);
        return sheet?.rows.find(row => row.code === code)?.shares10k;
      }
      async function fund(code: string): Promise<CrossFund | undefined> {
        const params = { ticker: code, days: 3 };
        const nav = await get('eastmoney:fund-net-value', params) ?? await get('lixinger:fund-net-value', params);
        if (!nav || !Array.isArray(nav.rows)) return;
        const series = nav.rows.flatMap(row =>
          isRecord(row) && isText(row.date) && /^\d{4}-\d{2}-\d{2}$/.test(row.date) && isNumber(row.netValue) && row.netValue > 0
            ? [{ date: row.date, netValue: row.netValue, split: row.splitFactor }] : [])
          .sort((a,b) => b.date.localeCompare(a.date));
        const [last, prior] = series;
        if (!last) return;
        prices.set(code, new Map(series.map(p => [p.date, p.netValue])));
        const value = { code, date: last.date, nav: last.netValue };
        if (!prior || prior.date === last.date || last.split != null || Math.abs(last.netValue / prior.netValue - 1) > 0.2) return value;
        const [now, before] = await Promise.all([shares(code, last.date), shares(code, prior.date)]);
        if (now == null || before == null) return value;
        return { ...value, since: prior.date, flow: (now - before) * last.netValue / 10000 };
      }
      const rows: CrossFund[] = [];
      const codes = Object.keys(CROSS_BORDER);
      for (let i = 0; i < codes.length; i += 2) {
        for (const row of await Promise.all(codes.slice(i, i + 2).map(fund))) if (row) rows.push(row);
      }
      if (!rows.length) throw new Error('No cross-border NAV data');
      // QDII 的最近净值日可能不同。权重只比较五只都披露的最近两天，不用缺项重算分母。
      const dates = [...prices.get(codes[0]!)?.keys() ?? []].filter(day => codes.every(code => prices.get(code)?.has(day)));
      const [date, since] = dates;
      if (!date || !since) return { rows };
      async function assets(day: string) {
        const values = await Promise.all(codes.map(async code => {
          const units = await shares(code, day);
          return units == null ? NaN : units * prices.get(code)!.get(day)!;
        }));
        const total = values.reduce((a, b) => a + b, 0);
        return total > 0 ? values.map(value => value / total * 100) : undefined;
      }
      const [now, before] = await Promise.all([assets(date), assets(since)]);
      if (!now || !before) return { rows };
      const weights = codes.map((code, i) => ({ code, pct: now[i]!, delta: now[i]! - before[i]! }));
      return { rows, basket: { date, since, weights } };
    },
  };
}
