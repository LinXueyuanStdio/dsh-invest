/** 逐笔历史、最近一笔和涨跌榜。v3 分开传 sort、order，期货 v1 用复合排序。 */
import { fullMarketPaths } from '../quote.ts';
import { instruments, type MassiveInstrumentKind } from '../symbols.ts';
import { choiceParam, DatasetError, dateParam, integerParam, massiveId, textParam, type MassiveDatasetSpec } from './factory.ts';

const labels = {
  stock: ['美股', 'Stock'], option: ['期权', 'Option'], fx: ['外汇', 'FX'],
  crypto: ['加密', 'Crypto'], futures: ['期货', 'Futures'],
} as const;

function symbol(params: Readonly<Record<string, unknown>>, kind: MassiveInstrumentKind): string {
  const ticker = instruments[kind].symbol(textParam(params, 'ticker', { required: true })!);
  if (!ticker) throw new DatasetError('bad-args', 'ticker 与市场不匹配');
  return encodeURIComponent(ticker);
}

function time(params: Readonly<Record<string, unknown>>, key: string): string | undefined {
  const raw = textParam(params, key);
  return raw && /^\d{19}$/.test(raw) ? raw : dateParam(params, key);
}

function ticks(kind: keyof typeof labels, resource: 'trades' | 'quotes'): MassiveDatasetSpec {
  const [zh, en] = labels[kind];
  const prefix = kind === 'futures' ? '/futures/v1' : '/v3';
  return {
    id: massiveId(`${kind}-${resource}`),
    title: { zh: zh + (resource === 'trades' ? '逐笔成交' : '逐笔报价'), en: `${en} ${resource}` },
    bucket: instruments[kind].bucket,
    path: (params) => `${prefix}/${resource}/${symbol(params, kind)}`,
    params: {
      ticker: { type: 'string', description: 'Massive 标的代码' },
      from: { type: 'string', description: '起点，YYYY-MM-DD 或纳秒时间戳字符串' },
      to: { type: 'string', description: '终点，YYYY-MM-DD 或纳秒时间戳字符串' },
      order: { type: 'string', description: 'asc / desc，默认 desc' },
      limit: { type: 'number', description: '默认 100，最多 50000' },
    },
    query(params) {
      const order = choiceParam(params, 'order', ['asc', 'desc']) ?? 'desc';
      return {
        'timestamp.gte': time(params, 'from'), 'timestamp.lte': time(params, 'to'),
        limit: integerParam(params, 'limit', { max: 50000, fallback: 100 }),
        ...(kind === 'futures' ? { sort: `timestamp.${order}` } : { sort: 'timestamp', order }),
      };
    },
  };
}

function last(kind: 'stock' | 'option', resource: 'trade' | 'quote'): MassiveDatasetSpec {
  const [zh, en] = labels[kind];
  return {
    id: massiveId(`${kind}-last-${resource}`),
    title: { zh: zh + (resource === 'trade' ? '最新成交' : '最新报价'), en: `${en} last ${resource}` },
    bucket: instruments[kind].bucket,
    path: (params) => `/v2/last/${resource === 'trade' ? 'trade' : 'nbbo'}/${symbol(params, kind)}`,
    params: { ticker: { type: 'string', description: 'Massive 标的代码' } },
  };
}

function movers(kind: keyof typeof fullMarketPaths): MassiveDatasetSpec {
  const [zh, en] = labels[kind];
  return {
    id: massiveId(`${kind}-movers`),
    title: { zh: zh + '涨跌榜', en: `${en} top market movers` },
    bucket: instruments[kind].bucket,
    path: (params) => `${fullMarketPaths[kind]}/${choiceParam(params, 'direction', ['gainers', 'losers']) ?? 'gainers'}`,
    params: { direction: { type: 'string', description: 'gainers / losers，默认 gainers' } },
  };
}

export function marketDatasets(): readonly MassiveDatasetSpec[] {
  return [
    ticks('stock', 'trades'), ticks('stock', 'quotes'), ticks('option', 'trades'), ticks('option', 'quotes'),
    ticks('crypto', 'trades'), ticks('fx', 'quotes'), ticks('futures', 'trades'), ticks('futures', 'quotes'),
    last('stock', 'trade'), last('stock', 'quote'), last('option', 'trade'),
    movers('stock'), movers('fx'), movers('crypto'),
  ];
}
