import type { DatasetProvider, InvestReadsService } from 'dsh-invest';
import { ASSET_IDS, GLOBAL, type Correlation, type Ratio } from '../shared/global-scenes.ts';
import { isNumber, isRecord, isText } from '../shared/scene-validate.ts';

interface Close { date: string; price: number }
function performance(id: string, points: Close[]) {
  const last = points.at(-1);
  if (!last || points.length < 2 || !Number.isFinite(Date.parse(last.date))) return;
  const compare = (base?: Close) => base && (last.price / base.price - 1) * 100;
  const recent = points.slice().reverse();
  const before = (key: string) => {
    const base = recent.find(p => p.date <= key);
    // 长假允许向前取最近交易日，不能用短窗口首日冒充期初。
    return base && Date.parse(key) - Date.parse(base.date) <= 10 * 86400000 ? compare(base) : undefined;
  };
  const end = Date.parse(last.date);
  const start = (days: number) => new Date(end - days * 86400000).toISOString().slice(0, 10);
  return { id, ...last, day: compare(points.at(-2)), week: before(start(7)), month: before(start(30)),
    ytd: before(String(Number(last.date.slice(0, 4)) - 1) + '-12-31') };
}

function pearson(a: number[], b: number[]) {
  const avg = (v: number[]) => v.reduce((sum, x) => sum + x, 0) / v.length;
  const ax = avg(a), bx = avg(b);
  let aa = 0, bb = 0, ab = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]! - ax, y = b[i]! - bx;
    aa += x * x;
    bb += y * y;
    ab += x * y;
  }
  return aa && bb ? Math.max(-1, Math.min(1, ab / Math.sqrt(aa * bb))) : null;
}

// 先交交易日再算相邻收益，BTC 在周末的变化计入下一个共同交易日。
export function analysis(values: Map<string, Close[]>) {
  const prices = new Map(Array.from(values, ([id, points]) => [
    id, new Map(points.filter(p => p.price > 0).map(p => [p.date, p.price])),
  ]));
  function common(ids: readonly string[]) {
    return Array.from(prices.get(ids[0]!)?.keys() ?? []).filter(day => ids.every(id => prices.get(id)?.has(day))).sort();
  }
  const sessions = common(ASSET_IDS);
  const correlations: Correlation[] = [];
  for (const days of [30, 90]) {
    if (sessions.length <= days) continue;
    const window = sessions.slice(-days - 1);
    const returns = ASSET_IDS.map(id => {
      const points = prices.get(id)!;
      return window.slice(1).map((day, i) => points.get(day)! / points.get(window[i]!)! - 1);
    });
    correlations.push({ start: window[0]!, date: window.at(-1)!, days,
      matrix: returns.map(left => returns.map(right => pearson(left, right))) });
  }
  const ratios: Ratio[] = [];
  for (const [id, a, b, scale] of [
    ['goldSilver', 'gold', 'silver', 1], ['goldOil', 'gold', 'oil', 1], ['copperGold', 'copper', 'gold', 1000],
  ] as const) {
    const dates = common([a, b]).slice(-21);
    if (dates.length < 2) continue;
    ratios.push({ id, date: dates.at(-1)!, values: dates.map(d => prices.get(a)!.get(d)! * scale / prices.get(b)!.get(d)!) });
  }
  return { correlations, ratios };
}

// 日线只在宿主汇合，客户端多张卡共用同一份小快照。
export function returnsDataset(reads: InvestReadsService, plugin: string): DatasetProvider {
  return {
    id: GLOBAL.returns, plugin, minIntervalMs: 300000, cacheTtlMs: 300000,
    title: { zh: '全球价格表现', en: 'World price returns' },
    async read({ workspace, signal }) {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(11000)]);
      async function read(id: string, params: Record<string, unknown>) {
        if (!reads.hasDataset(id)) return;
        const result = await reads.dataset(id, params, { workspace, signal: deadline }).catch(() => undefined);
        signal.throwIfAborted();
        if (result?.ok && !result.stale && isRecord(result.data) && Array.isArray(result.data.rows)) return result.data.rows;
      }
      const [world, csi, tech] = await Promise.all([
        read('yahoo:world-closes', {}),
        read('tencent:etf-history', { symbol: 'sh000300' }),
        read('tencent:etf-history', { symbol: 'hkHSTECH' }),
      ]);
      const values = new Map<string, Close[]>();
      const hourly = new Set<string>();
      for (const row of world ?? []) {
        if (!isRecord(row) || !isText(row.id) || !Array.isArray(row.closes)) continue;
        if (row.hourly === true) hourly.add(row.id);
        values.set(row.id, row.closes.flatMap(p => Array.isArray(p) && isText(p[0]) && isNumber(p[1])
          ? [{ date: p[0], price: p[1] }] : []));
      }
      for (const [id, series] of [['csi300', csi], ['hstech', tech]] as const) {
        values.set(id, (series ?? []).flatMap(p => isRecord(p) && isText(p.date) && isNumber(p.close)
          ? [{ date: p.date, price: p.close }] : []));
      }
      const rows = Array.from(values, ([id, points]) => {
        const row = performance(id, points);
        return row && hourly.has(id) ? { ...row, hourly: true } : row;
      }).filter(Boolean);
      if (!rows.length) throw new Error('No global daily history');
      const metrics = analysis(values);
      return { rows, ...(metrics.correlations.length && { correlations: metrics.correlations }),
        ...(metrics.ratios.length && { ratios: metrics.ratios }) };
    },
  };
}
