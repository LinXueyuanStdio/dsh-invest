import type { DatasetProvider, InvestReadsService } from 'dsh-invest';
import { GLOBAL } from '../shared/global-scenes.ts';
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

// 日线只在宿主汇合，客户端三张卡共用同一份小快照。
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
      for (const row of world ?? []) {
        if (!isRecord(row) || !isText(row.id) || !Array.isArray(row.closes)) continue;
        values.set(row.id, row.closes.flatMap(p => Array.isArray(p) && isText(p[0]) && isNumber(p[1])
          ? [{ date: p[0], price: p[1] }] : []));
      }
      for (const [id, series] of [['csi300', csi], ['hstech', tech]] as const) {
        values.set(id, (series ?? []).flatMap(p => isRecord(p) && isText(p.date) && isNumber(p.close)
          ? [{ date: p.date, price: p.close }] : []));
      }
      const rows = Array.from(values, ([id, points]) => performance(id, points)).filter(Boolean);
      if (!rows.length) throw new Error('No global daily history');
      return { rows };
    },
  };
}
