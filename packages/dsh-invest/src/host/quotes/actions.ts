/** 由调用会话的工作区读取公开报价、K 线、逐笔与盘口。 */
import { codedError, type ActionRunContext, type InvestAction } from '../../shared/actions.ts';
import type { ActionRegistry } from '../../shared/actions/registry.ts';
import { instrumentRefKey } from '../../shared/invest/identity.ts';
import { BASE_QUOTE_FIELDS, isQuoteFieldId, ROW_CONTRACT_FIELDS } from '../../shared/invest/quote.ts';
import { canonicalTimeframe } from '../../shared/market/time.ts';
import type { WatchlistQuote } from '../../shared/watchlist.ts';
import { optionalInteger, recordOf, requiredText, stringsOf } from '../actions/inputs.ts';
import { INSTRUMENT_SCHEMA, instrumentOf, type ActionInstrument } from '../data/instrument-ref.ts';
import type { HostFeed } from '../feed/index.ts';
import type { MuxBroker } from '../mux/broker.ts';
import type { WorkspaceHints } from '../workspace.ts';
import type { QuoteService } from './service.ts';
import { readPublicSnapshot } from './snapshot.ts';

const INSTRUMENTS_MAX = 20;
const FIELDS_MAX = 16;
const TIMEOUT_MS = 20_000;
const EXAMPLE = { venue: 'binance', market: 'spot', ticker: 'BTCUSDT' };

export interface QuoteActionDeps {
  readonly workspaceOf?: (context?: ActionRunContext) => Promise<string | undefined>;
  readonly venues?: () => readonly string[];
  readonly feed?: (hints: WorkspaceHints) => Promise<Pick<HostFeed, 'bars'>>;
  readonly mux?: () => Pick<MuxBroker, 'subscribe'> | undefined;
}

const COMMON = {
  side: 'host',
  idempotency: 'pure',
  timeoutMs: TIMEOUT_MS,
  errors: ['bad-args', 'not-implemented', 'data-unavailable', 'superseded', 'timeout'],
  links: ['data.search_instrument', 'data.view_instrument'],
} as const;

function checkedInstrument(value: unknown, venues?: readonly string[]): ActionInstrument {
  const instrument = instrumentOf(value);
  if (venues && !venues.includes(instrument.venue)) {
    throw codedError('bad-args', '没有这个 venue，请用 data.search_instrument 查找完整标的');
  }
  return instrument;
}

/** 未知异常和 provider 原文可能含 URL 或凭据，只用错误码分类。 */
function readError(error: unknown) {
  const { code, retryAfterMs } = recordOf(error) ?? {};
  switch (code) {
    case 'rate-limited':
    case 'upstream-error':
      return Object.assign(new Error('行情源暂时不可用，请稍后重试'), { code, retryAfterMs });
    case 'cancelled': return codedError('superseded', '行情读取已取消');
    case 'bad-args': return codedError('bad-args', '请用 data.search_instrument 核对标的、市场及请求的周期');
    case 'not-covered':
    case 'unsupported':
    case 'not-implemented':
      return codedError('not-implemented', '数据源未覆盖本次行情请求，请用 data.search_instrument 选择其他来源或周期');
    default: return codedError('data-unavailable', '行情暂不可用，请稍后重试或用 data.search_instrument 查找其他来源');
  }
}

/** 统一为一次读取限定时间，包括工作区解析和等待首帧。共享 feed 无法中止时仍应及时返回。 */
async function readOnce(
  deps: QuoteActionDeps,
  context: ActionRunContext | undefined,
  read: (workspace: string | undefined, signal: AbortSignal) => Promise<unknown>,
) {
  const controller = new AbortController();
  const cancel = () => controller.abort(codedError('superseded', '行情读取已取消'));
  if (context?.signal?.aborted) cancel();
  context?.signal?.addEventListener('abort', cancel, { once: true });
  const { signal } = controller;
  const deadline = setTimeout(() => controller.abort(codedError('timeout', '等待行情超时')), TIMEOUT_MS);
  try {
    signal.throwIfAborted();
    const stopped = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    const task = async () => {
      const workspace = await deps.workspaceOf?.(context);
      signal.throwIfAborted();
      return read(workspace, signal);
    };
    return await Promise.race([stopped, task()]);
  } catch (error) {
    signal.throwIfAborted();
    throw readError(error);
  } finally {
    clearTimeout(deadline);
    context?.signal?.removeEventListener('abort', cancel);
    controller.abort();
  }
}

const QUOTE_FIELDS = {
  price: { type: 'number', description: '最新价' },
  prevClose: { type: 'number', description: '前收，字段 id 为 prev-close' },
  pct: { type: 'number', description: '涨跌幅，1.23 表示 +1.23%' },
  chg: { type: 'number', description: '涨跌额' },
  open: { type: 'number' }, high: { type: 'number' }, low: { type: 'number' },
  volume: { type: 'number' }, amount: { type: 'number' },
  turnover: { type: 'number', description: '换手率（%）' },
  vr: { type: 'number', description: '量比' },
  funding: { type: 'number', description: '资金费率（%）' },
};

/** 不投影自选展示用的占位值和走势序列，保留真实的 0。 */
function rowView(quote: WatchlistQuote, instrument: ActionInstrument, fields: readonly string[]) {
  const values: Record<string, number> = {};
  const cells: Record<string, number | string> = {};
  const missingFields = [];
  for (const field of new Set([...ROW_CONTRACT_FIELDS, ...fields])) {
    const key = field === 'prev-close' ? 'prevClose' : field;
    const known = Object.hasOwn(QUOTE_FIELDS, key);
    const direct = known ? quote[key as keyof typeof QUOTE_FIELDS] : undefined;
    const cell = quote.cells && Object.hasOwn(quote.cells, field) ? quote.cells[field] : undefined;
    const value = direct ?? cell;
    const placeholder = quote.fieldAsOf && ['prev-close', 'pct', 'chg'].includes(field)
      && !Object.hasOwn(quote.fieldAsOf, field);
    if (!placeholder && typeof value === 'number' && Number.isFinite(value)) {
      (known ? values : cells)[key] = value;
    } else if (typeof cell === 'string' && cell.trim() !== '' && !known) {
      cells[field] = cell;
    } else {
      missingFields.push({
        field, reason: placeholder ? '缺少推算该字段的前收或涨跌数据' : '本次报价未提供该字段的有效值',
        ...(field === 'funding' ? {
          next: { name: 'data.view_instrument', args: { instrument, sections: ['funding'] } },
        } : {}),
      });
    }
  }
  return {
    instrument, ...values, missingFields, ...(Object.keys(cells).length ? { cells } : {}),
    providerId: quote.providerId, asOf: quote.asOf, fetchedAt: quote.fetchedAt, stale: quote.stale,
  };
}

function quoteAction(service: Pick<QuoteService, 'readRows'>, deps: QuoteActionDeps): InvestAction {
  return {
    ...COMMON,
    name: 'data.read_quotes',
    title: '批量读取最新价、涨跌和指定行情字段，列明缺失的标的和字段',
    args: {
      type: 'object', additionalProperties: false, required: ['instruments'],
      properties: {
        instruments: { type: 'array', minItems: 1, maxItems: INSTRUMENTS_MAX, items: INSTRUMENT_SCHEMA },
        fields: {
          type: 'array', minItems: 1, maxItems: FIELDS_MAX, items: { type: 'string' },
          description: '额外字段 id，例如 volume、amount、turnover、vr、funding 或插件字段。默认含 volume、amount。',
        },
      },
    },
    returns: {
      type: 'object', required: ['quotes', 'missing'],
      properties: {
        quotes: {
          type: 'array',
          items: {
            type: 'object', required: ['instrument', 'missingFields'],
            properties: {
              instrument: INSTRUMENT_SCHEMA, ...QUOTE_FIELDS,
              cells: { type: 'object', description: '指定的其他行情字段' },
              missingFields: { type: 'array', items: {
                type: 'object', required: ['field', 'reason'],
                properties: { field: { type: 'string' }, reason: { type: 'string' }, next: { type: 'object' } },
              } },
              providerId: { type: 'string' }, asOf: { type: 'integer' }, fetchedAt: { type: 'integer' },
              stale: { type: 'boolean' },
            },
          },
        },
        missing: { type: 'array', items: {
          type: 'object', required: ['instrument', 'reason'],
          properties: { instrument: INSTRUMENT_SCHEMA, reason: { type: 'string' } },
        } },
      },
    },
    examples: [{ instruments: [EXAMPLE], fields: ['amount', 'volume'] }],
    async run(args, context) {
      const input = recordOf(args)?.instruments;
      if (!Array.isArray(input) || !input.length || input.length > INSTRUMENTS_MAX) {
        throw codedError('bad-args', `instruments 必须有 1 至 ${INSTRUMENTS_MAX} 项`);
      }
      const instruments = new Map<string, ActionInstrument>();
      const venues = deps.venues?.();
      for (const value of input) {
        const instrument = checkedInstrument(value, venues);
        instruments.set(instrumentRefKey(instrument), instrument);
      }
      const fields = stringsOf(args, 'fields', FIELDS_MAX) ?? BASE_QUOTE_FIELDS;
      if (!fields.every(isQuoteFieldId)) throw codedError('bad-args', 'fields 请使用小写字段 id，如 prev-close 或 funding');
      return readOnce(deps, context, async (workspace, signal) => {
        const result = await service.readRows([...instruments.values()], { workspace, fields, signal });
        if (!result.ok) throw result.cause ?? codedError('data-unavailable', '没有取得报价');
        const byKey = new Map(result.quotes.map((quote) => [quote.key, quote]));
        const quotes = [];
        const missing = [];
        for (const [key, instrument] of instruments) {
          const quote = byKey.get(key);
          if (quote) quotes.push(rowView(quote, instrument, fields));
          else missing.push({ instrument, reason: '本次报价没有覆盖该标的，请用 data.search_instrument 核对市场和代码' });
        }
        if (!quotes.length) throw codedError('data-unavailable', '没有取得报价');
        return { quotes, missing };
      });
    },
  };
}

const numeric = { type: 'number' };
const levels = { type: 'array', items: {
  type: 'object', required: ['price', 'volume'], properties: { price: numeric, volume: numeric },
} };
const seriesResults = {
  orderbook: {
    type: 'object', required: ['bids', 'asks', 'marketClosed'], description: '买卖档从最优价开始，marketClosed 表示休市',
    properties: { bids: levels, asks: levels, marketClosed: { type: 'boolean' } },
  },
  bars: {
    type: 'array', description: '升序 OHLCV，time 为开盘时间（毫秒）',
    items: {
      type: 'object', required: ['time', 'open', 'high', 'low', 'close'],
      properties: {
        time: numeric, open: numeric, high: numeric, low: numeric, close: numeric,
        volume: numeric, quoteVolume: numeric, closeTime: numeric, trades: numeric,
        takerBuyVolume: numeric, takerBuyQuoteVolume: numeric,
      },
    },
  },
  trades: {
    type: 'array', description: '公开逐笔成交，timestamp 为毫秒',
    items: {
      type: 'object', required: ['price', 'amount', 'timestamp'],
      properties: {
        id: { type: 'string' }, price: numeric, amount: numeric, timestamp: numeric,
        side: { enum: ['buy', 'sell'] }, contracts: numeric, maxAmountShortfall: numeric,
      },
    },
  },
};

function seriesAction(kind: 'bars' | 'trades' | 'orderbook', deps: QuoteActionDeps): InvestAction {
  const isBars = kind === 'bars';
  const max = isBars ? 200 : 100;
  const defaultLimit = isBars ? 30 : 20;
  const titles = {
    bars: '按标的、周期和可选时间范围读取 K 线',
    trades: '读取公开成交的首帧，单笔推送源只返回一笔',
    orderbook: '读取公开盘口快照，买卖两侧分别限制档数',
  };
  return {
    ...COMMON,
    name: `data.read_${kind}`,
    title: titles[kind],
    args: {
      type: 'object', additionalProperties: false, required: isBars ? ['instrument', 'timeframe'] : ['instrument'],
      properties: {
        instrument: INSTRUMENT_SCHEMA,
        ...(isBars ? {
          timeframe: { type: 'string', description: '例如 1m、1h、1d、1M' },
          from: { type: 'integer', minimum: 0, description: '起点，epoch 毫秒' },
          to: { type: 'integer', minimum: 0, description: '终点，epoch 毫秒' },
        } : {}),
        limit: { type: 'integer', minimum: 1, maximum: max, default: defaultLimit },
      },
    },
    examples: [{ instrument: EXAMPLE, ...(isBars ? { timeframe: '1h' } : {}), limit: 5 }],
    returns: {
      type: 'object', required: ['instrument', kind, 'stale'],
      properties: {
        instrument: INSTRUMENT_SCHEMA, limit: { type: 'integer' }, asOf: { type: 'integer' }, stale: { type: 'boolean' },
        ...(isBars ? { timeframe: { type: 'string' }, truncated: { type: 'boolean' } } : { replay: { type: 'boolean' } }),
        [kind]: seriesResults[kind],
      },
    },
    async run(args, context) {
      const instrument = checkedInstrument(recordOf(args)?.instrument, deps.venues?.());
      const limit = optionalInteger(args, 'limit', 1, max) ?? defaultLimit;
      if (kind !== 'bars') {
        return readOnce(deps, context, async (workspace, signal) => {
          const broker = deps.mux?.();
          if (!broker) throw codedError('not-implemented', '公共行情订阅服务未启用');
          return readPublicSnapshot(broker, kind, instrument, limit, workspace, signal);
        });
      }
      const timeframe = canonicalTimeframe(requiredText(args, 'timeframe', 24));
      if (!timeframe) throw codedError('bad-args', 'timeframe 需要有效周期，如 1m、1h 或 1d');
      const from = optionalInteger(args, 'from', 0, Number.MAX_SAFE_INTEGER);
      const to = optionalInteger(args, 'to', 0, Number.MAX_SAFE_INTEGER);
      if (from !== undefined && to !== undefined && from > to) throw codedError('bad-args', 'from 不能晚于 to');
      return readOnce(deps, context, async (workspace, signal) => {
        const feed = await deps.feed?.({ workspace, cwd: context?.cwd, sessionId: context?.sessionId });
        if (!feed) throw codedError('not-implemented', 'K 线服务未启用');
        signal.throwIfAborted();
        const result = await feed.bars({ ...instrument, timeframe, from, to, limit });
        const bars = result.bars.slice(-limit);
        if (!bars.length) throw codedError('data-unavailable', '未取得 K 线');
        return {
          instrument, timeframe, limit, bars, asOf: result.asOf, stale: result.stale === true,
          truncated: result.bars.length > limit || ('truncated' in result && result.truncated === true),
        };
      });
    },
  };
}

export function createQuoteActions(service: Pick<QuoteService, 'readRows'>, deps: QuoteActionDeps = {}): InvestAction[] {
  return [quoteAction(service, deps), seriesAction('bars', deps), seriesAction('trades', deps), seriesAction('orderbook', deps)];
}

export function registerQuoteActions(
  registry: ActionRegistry,
  service: Pick<QuoteService, 'readRows'>,
  deps: QuoteActionDeps = {},
): () => void {
  const disposers = [
    registry.describe('data.read_quotes', '公开行情用 data.read_quotes、data.read_bars、data.read_trades、data.read_orderbook，无需交易账户。'),
    ...createQuoteActions(service, deps).map((action) => registry.register(action)),
  ];
  return () => {
    for (const dispose of disposers.reverse()) dispose();
  };
}
