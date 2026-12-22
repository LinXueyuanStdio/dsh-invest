/** 线上模拟盘复用 Hub 的公共盘口与成交。一个工作区的同一标的只保留一段有界流水。 */
import { randomUUID } from 'node:crypto';
import type { DepthLevel, DepthSnapshot } from '../../shared/detail.ts';
import { marketOfKey } from '../../shared/invest/identity.ts';
import type { StreamTrade } from '../../shared/invest/stream.ts';
import type { InvestHub, HubSubscription } from '../invest/hub/index.ts';
import type { PaperMarketRef, PaperOrderFlow } from './executors.ts';
import { onlinePaperTickerOf } from './paper-online.ts';

const MAX_TRADES = 8192;
const IDLE_MS = 300_000;
const STALE_MS = 30_000;

function levels(rows: readonly DepthLevel[], sign: number): DepthLevel[] {
  return rows.filter((row) => row && Number.isFinite(row.price) && row.price > 0
    && Number.isFinite(row.volume) && row.volume > 0).sort((a, b) => sign * (a.price - b.price));
}

function subscribe(hub: Pick<InvestHub, 'subscribe'>, workspace: string, query: PaperMarketRef, remove: () => void) {
  const { venue, marketType, ticker } = query;
  const series = { venue, ...marketOfKey(marketType)!, symbol: onlinePaperTickerOf(ticker), timeframe: '1m' as const };
  let epoch = randomUUID();
  let depth: DepthSnapshot | undefined;
  let seq = 0;
  const trades: PaperOrderFlow['trades'][number][] = [];
  const seen = new Set<string>();
  const subscriptions: HubSubscription[] = [];
  let stopped = false;
  let unsupported = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ready!: () => void;
  const initial = new Promise<void>((resolve) => { ready = resolve; });
  let connected = 0;
  const offline = new Set<string>();
  function stop() {
    if (stopped) return;
    stopped = true;
    remove();
    clearTimeout(timer);
    for (const subscription of subscriptions) subscription.stop();
    ready();
  }
  function reset() {
    epoch = randomUUID();
    depth = undefined;
    trades.length = 0;
    seq = 0;
  }
  function onDepth(value: DepthSnapshot) {
    if (value?.marketClosed || value?.stale) { reset(); return; }
    if (!Array.isArray(value?.bids) || !Array.isArray(value.asks)) return;
    const asOf = value.asOf ?? Date.now();
    if (!Number.isFinite(asOf) || asOf < (depth?.asOf ?? 0) || Math.abs(Date.now() - asOf) > STALE_MS) return;
    if (depth && asOf - depth.asOf! > STALE_MS) reset();
    const bids = levels(value.bids, -1);
    const asks = levels(value.asks, 1);
    if ((!bids.length && !asks.length) || (bids[0] && asks[0] && bids[0].price >= asks[0].price)) {
      reset();
      return;
    }
    depth = { ...value, bids, asks, asOf };
    if (connected === 2) ready();
  }
  function onTrade(row: StreamTrade) {
    if (!row || (row.side !== 'buy' && row.side !== 'sell') || !Number.isFinite(row.timestamp)
      || !Number.isFinite(row.price) || row.price <= 0 || !Number.isFinite(row.amount) || row.amount <= 0
      || row.timestamp > Date.now() || row.timestamp < Date.now() - IDLE_MS) return;
    const key = row.id || [row.timestamp, row.side, row.price, row.amount].join('/');
    if (seen.has(key)) return;
    seen.add(key);
    trades.push({ ...row, seq: ++seq });
    if (seen.size > MAX_TRADES) seen.delete(seen.values().next().value!);
    if (trades.length > MAX_TRADES) trades.splice(0, MAX_TRADES / 4);
  }
  for (const channel of ['orderbook', 'trades'] as const) {
    void hub.subscribe(venue, {
      workspace, series, channel, ...(channel === 'orderbook' ? { depth: 20 } : {}),
    }, {
      push(frame) {
        if (stopped) return;
        // 轮询源在 retrying 后可能直接发有效数据，不另发 live。
        offline.delete(channel);
        if (offline.size) return;
        const data = (frame as { payload?: unknown })?.payload;
        if (channel === 'orderbook') onDepth(data as DepthSnapshot);
        else onTrade(data as StreamTrade);
      },
      status(state) {
        if (state === 'down') stop();
        else if (state === 'retrying') { offline.add(channel); reset(); }
        else offline.delete(channel);
      },
    }, { delivery: channel === 'trades' ? 'journal' : 'latest' }).then((subscription) => {
      if (stopped) { subscription.stop(); return; }
      subscriptions.push(subscription);
      if (++connected === 2 && depth) ready();
    }).catch((error) => {
      if (!stopped && error?.code === 'not-covered') unsupported = true;
      stop();
    });
  }
  return {
    stop,
    async read(): Promise<PaperOrderFlow | undefined | null> {
      clearTimeout(timer);
      timer = setTimeout(stop, IDLE_MS);
      timer.unref();
      let timeout: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([initial, new Promise<void>((resolve) => { timeout = setTimeout(resolve, 3000); })]);
      clearTimeout(timeout);
      if (unsupported) return undefined;
      if (stopped || connected !== 2 || !depth || Date.now() - depth.asOf! > STALE_MS) return null;
      return { epoch, depth, seq, trades: trades.slice() };
    },
  };
}

export function createPaperOrderFlow(
  hub: Pick<InvestHub, 'subscribe'>,
  channelsOf: (venue: string) => readonly string[] | undefined,
) {
  const tapes = new Map<string, ReturnType<typeof subscribe>>();
  return {
    async read(root: string, query: PaperMarketRef): Promise<PaperOrderFlow | undefined | null> {
      const channels = channelsOf(query.venue);
      if (!channels?.includes('orderbook') || !channels.includes('trades') || !marketOfKey(query.marketType)) return undefined;
      const key = JSON.stringify([root, query.venue, query.marketType, query.exchange, query.ticker]);
      let tape = tapes.get(key);
      if (!tape) {
        tape = subscribe(hub, root, query, () => tapes.delete(key));
        tapes.set(key, tape);
      }
      return tape.read();
    },
    dispose() {
      for (const tape of tapes.values()) tape.stop();
    },
  };
}
