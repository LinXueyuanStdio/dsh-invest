import type { DatasetProvider, InvestReadsService } from 'dsh-invest';
import { DAILY, type Contract, type DailyBoard } from '../shared/derivatives.ts';
import { isNumber, isRecord, isText } from '../shared/scene-validate.ts';

const exchanges = ['cffex', 'shfe', 'ine', 'czce', 'gfex'];
const commodities = [['shfe', 'sn'], ['shfe', 'cu'], ['ine', 'sc'], ['czce', 'ma'], ['gfex', 'lc']] as const;

interface Report {
  date: string;
  coverage: string;
  rows: Contract[];
}

// 每品种按持仓量取第一，同持仓时优先成交量。合约代码沿用交易所原值。
function contracts(rows: unknown[], options: boolean, filter?: string) {
  const leaders = new Map<string, Contract & { interest: number }>();
  const results: Contract[] = [];
  for (const r of rows) {
    if (!isRecord(r) || !isText(r.product) || !isText(r.symbol) || !isNumber(r.volume)
      || !isNumber(r.close) || !isNumber(r.prevSettle) || r.prevSettle <= 0 || r.close <= 0 || r.volume <= 0) continue;
    const product = r.product.toLowerCase();
    if (filter && product !== filter) continue;
    const change = Number((r.close - r.prevSettle).toFixed(6));
    const row: Contract = { product, symbol: r.symbol, volume: r.volume, close: r.close,
      change, pct: change / r.prevSettle * 100 };
    if (options) {
      if (!filter && !['io', 'mo', 'ho'].includes(product)) continue;
      if ((r.right === 'call' || r.right === 'put') && isNumber(r.strike)) {
        results.push({ ...row, right: r.right, strike: r.strike });
      }
    } else if (isNumber(r.openInterest) && r.openInterest > 0) {
      const prior = leaders.get(product);
      if (!prior || r.openInterest > prior.interest || (r.openInterest === prior.interest && row.volume > prior.volume)) {
        if (isNumber(r.openInterestChange)) row.interestChange = r.openInterestChange;
        leaders.set(product, { ...row, interest: r.openInterest });
      }
    }
  }
  return options ? results : [...leaders.values()];
}

export function dailyDataset(reads: InvestReadsService, plugin: string): DatasetProvider {
  return {
    id: DAILY, plugin, minIntervalMs: 60000, cacheTtlMs: 300000, maxBytes: 1024 * 1024,
    title: { zh: '期货与期权收盘排行', en: 'Futures and options at close' },
    description: { zh: '交易所日行情，涨跌相对昨结算', en: 'Daily exchange reports versus previous settlement' },
    params: { kind: { type: 'string', description: 'futures / index / commodity' } },
    async read(ctx) {
      const kind = ctx.params.kind ?? 'futures';
      if (kind !== 'futures' && kind !== 'index' && kind !== 'commodity') throw new Error('Invalid contract kind');
      const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(11000)]);
      async function get(id: string, params: Record<string, unknown>) {
        if (!reads.hasDataset(id)) return;
        const response = await reads.dataset(id, params, { signal, workspace: ctx.workspace }).catch(() => undefined);
        ctx.signal.throwIfAborted();
        if (!response?.ok || response.stale || !isRecord(response.data)) return;
        const { date, rows, total } = response.data;
        if (isText(date) && /^\d{4}-\d{2}-\d{2}$/u.test(date) && Array.isArray(rows) && rows.length === total) {
          return { date, rows };
        }
      }
      async function report(exchange: string, filter?: string): Promise<Report | undefined> {
        const options = kind !== 'futures';
        const id = exchange + (options ? ':option-daily' : ':futures-daily');
        if (!reads.hasDataset(id)) return;
        let params: Record<string, unknown> = { limit: 4000, ...(filter ? { product: filter } : {}) };
        if (exchange === 'gfex') {
          // 广期所期权要求指定交易日，节假日沿用期货日报回溯出的日期。
          const date = options ? (await get('gfex:futures-daily', { date: 'latest' }))?.date : 'latest';
          if (!date) return;
          params = { date };
        }
        const value = await get(id, params);
        if (!value) return;
        const rows = contracts(value.rows, options, filter);
        if (rows.length) return { date: value.date, coverage: filter ?? exchange, rows };
      }
      const reports = await Promise.all(kind === 'futures' ? exchanges.map(ex => report(ex))
        : kind === 'index' ? [report('cffex')] : commodities.map(([ex, product]) => report(ex, product)));
      ctx.signal.throwIfAborted();
      const date = reports.map(r => r?.date ?? '').sort().at(-1);
      if (!date) throw new Error('No daily reports available');
      const current = reports.filter((r): r is Report => r?.date === date);
      return { date, coverage: current.map(r => r.coverage), rows: current.flatMap(r => r.rows) } satisfies DailyBoard;
    },
  };
}
