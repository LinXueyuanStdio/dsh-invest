/** Massive 的频道名与帧格式。交易和最新价可共享同一笔上游成交。 */
import type { StreamBidAsk, StreamChannel, StreamSpec, StreamTicker, StreamTrade } from 'dsh-invest';
import { numberOf, textOf } from './parse.ts';
import { instruments, type MassiveInstrumentKind } from './symbols.ts';

const standard = { bars: 'AM', ticker: 'T', trades: 'T', bidsAsks: 'Q' };
export const channels: Record<MassiveInstrumentKind, Partial<Record<StreamChannel, string>>> = {
  stock: standard,
  option: standard,
  futures: standard,
  index: { bars: 'AM', ticker: 'V' },
  fx: { bars: 'CA', ticker: 'C', bidsAsks: 'C' },
  crypto: { bars: 'XA', ticker: 'XT', trades: 'XT', bidsAsks: 'XQ' },
};

function pairOf(kind: MassiveInstrumentKind, ticker: string): string | undefined {
  if (kind === 'fx') return ticker.slice(2, 5) + '-' + ticker.slice(5);
  if (kind !== 'crypto') return ticker;
  // REST 的 X:BTCUSD 没有分隔符。不能把 USDT 当成三字母计价币。
  const pair = /^(.+?)-?(USDT|USDC|BTC|ETH|USD|EUR|GBP|JPY|AUD)$/.exec(ticker.slice(2));
  return pair ? `${pair[1]}-${pair[2]}` : undefined;
}

export function channelOf(kind: MassiveInstrumentKind, spec: StreamSpec): string {
  const prefix = channels[kind][spec.channel];
  const ticker = instruments[kind].symbol(spec.series.symbol);
  const symbol = ticker && pairOf(kind, ticker);
  if (!prefix || !symbol || (spec.channel === 'bars' && spec.series.timeframe !== '1m')) {
    throw new RangeError('Massive 不支持此标的、频道或推送周期。');
  }
  return `${prefix}.${symbol}`;
}

type Event = Record<string, unknown>;

export function eventChannel(event: Event): string | undefined {
  const ev = textOf(event['ev']);
  const symbol = textOf(event['sym'] ?? event['pair'] ?? event['T'] ?? event['p']);
  return ev && symbol ? `${ev}.${symbol.replace('/', '-')}` : undefined;
}

interface MinuteBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export function payloadOf(row: Event, channel: StreamChannel): MinuteBar | StreamTicker | StreamTrade | StreamBidAsk | undefined {
  if (channel === 'bars') {
    const time = numberOf(row['s']);
    const open = numberOf(row['o']);
    const high = numberOf(row['h']);
    const low = numberOf(row['l']);
    const close = numberOf(row['c']);
    if (!time || open === undefined || high === undefined || low === undefined || close === undefined) return;
    return { time, open, high, low, close, volume: numberOf(row['v']) };
  }
  const timestamp = numberOf(row['t']);
  if (!timestamp) return;
  if (channel === 'bidsAsks' || row['ev'] === 'C') {
    const bid = numberOf(row['bp'] ?? row['b']);
    const ask = numberOf(row['ap'] ?? row['a']);
    if (bid === undefined && ask === undefined) return;
    if (channel === 'ticker') {
      return { bid, ask, timestamp, last: bid && ask ? (bid + ask) / 2 : undefined };
    }
    return { bid, ask, timestamp, bidVolume: numberOf(row['bs']), askVolume: numberOf(row['as']) };
  }
  const price = numberOf(row['val'] ?? row['p']);
  if (price === undefined) return;
  if (channel === 'ticker') return { last: price, timestamp };
  const amount = numberOf(row['ds'] ?? row['s']);
  if (amount === undefined || amount <= 0) return;
  const id = row['i'] ?? row['q'];
  return { price, amount, timestamp, id: typeof id === 'number' ? String(id) : textOf(id) };
}
