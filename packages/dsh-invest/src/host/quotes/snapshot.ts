/** 公开行情只取一帧。工作区由宿主解析，调用者不能指定凭据或私有通道。 */
import { codedError } from '../../shared/actions.ts';
import type { DepthLevel } from '../../shared/detail.ts';
import { marketOfKey } from '../../shared/invest/identity.ts';
import type { StreamTrade } from '../../shared/invest/stream.ts';
import { recordOf } from '../actions/inputs.ts';
import type { ActionInstrument } from '../data/instrument-ref.ts';
import type { MuxBroker } from '../mux/broker.ts';
import type { MuxSink } from '../mux/server.ts';

type PublicKind = 'trades' | 'orderbook';
interface Frame {
  readonly payload: unknown;
  readonly meta?: Parameters<MuxSink['push']>[1];
}

function numberOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw codedError('data-unavailable', '行情帧缺少有效数值');
  }
  return value;
}

/** 只采纳公共逐笔契约里的字段。 */
function tradeOf(value: unknown): StreamTrade {
  const row = recordOf(value);
  const side = row?.side;
  return {
    ...(typeof row?.id === 'string' ? { id: row.id } : {}),
    price: numberOf(row?.price),
    amount: numberOf(row?.amount),
    timestamp: numberOf(row?.timestamp),
    ...(side === 'buy' || side === 'sell' ? { side } : {}),
    ...(row?.contracts === undefined ? {} : { contracts: numberOf(row.contracts) }),
    ...(row?.maxAmountShortfall === undefined ? {} : { maxAmountShortfall: numberOf(row.maxAmountShortfall) }),
  };
}

function levelsOf(value: unknown, limit: number): DepthLevel[] {
  if (!Array.isArray(value)) throw codedError('data-unavailable', '盘口缺少档位');
  return value.slice(0, limit).map((entry: unknown) => {
    const level = recordOf(entry);
    return { price: numberOf(level?.price), volume: numberOf(level?.volume) };
  });
}

/** 读到首帧、超时和取消都由调用方收回 signal。句柄可能晚于首帧返回。 */
export async function readPublicSnapshot(
  broker: Pick<MuxBroker, 'subscribe'>,
  kind: PublicKind,
  instrument: ActionInstrument,
  limit: number,
  workspace: string | undefined,
  signal: AbortSignal,
) {
  const market = marketOfKey(instrument.market);
  if (market === undefined) throw codedError('bad-args', '未知市场键');
  const { payload, meta } = await new Promise<Frame>((resolve, reject) => {
    void broker.subscribe({
      kind, workspace, signal,
      key: {
        venue: instrument.venue, symbol: instrument.ticker, ...market, timeframe: '1m',
        ...(kind === 'orderbook' ? { depth: limit } : { limit }),
      },
      sink: {
        push(payload, meta) {
          if (signal.aborted) return false;
          resolve({ payload, meta });
          return true;
        },
        status(state) {
          if (state === 'down') reject({ code: 'down' });
        },
        error(code) { reject({ code }); },
      },
    }).then((handle) => {
      const release = () => {
        try { handle.stop(); } catch { /* 上游已经停止 */ }
      };
      if (signal.aborted) release();
      else signal.addEventListener('abort', release, { once: true });
    }, reject);
  });
  const info = { instrument, limit, replay: meta?.replay === true };
  if (kind === 'trades') {
    // 推送源一次可只给一笔，limit 是上限，不为凑数保持订阅。
    const rows = Array.isArray(payload) ? payload : [payload];
    const trades = rows.slice(-limit).map(tradeOf);
    if (!trades.length) throw codedError('data-unavailable', '当前没有逐笔成交');
    const asOf = meta?.asOf ?? trades.at(-1)!.timestamp;
    return { ...info, trades, asOf, stale: meta?.stale === true };
  }
  const book = recordOf(payload);
  const bids = levelsOf(book?.bids, limit);
  const asks = levelsOf(book?.asks, limit);
  const marketClosed = book?.marketClosed === true;
  if (!bids.length && !asks.length && !marketClosed) throw codedError('data-unavailable', '当前盘口为空');
  const asOf = book?.asOf ?? meta?.asOf;
  return {
    ...info, orderbook: { bids, asks, marketClosed },
    ...(asOf === undefined ? {} : { asOf: numberOf(asOf) }),
    stale: meta?.stale === true || book?.stale === true,
  };
}
