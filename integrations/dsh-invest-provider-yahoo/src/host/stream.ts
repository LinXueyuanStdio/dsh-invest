import type { StreamFacet, StreamFrame, StreamSpec } from 'dsh-invest';
import { YahooError } from './parse.ts';
import { pricingOf } from './pricing.ts';

const STREAM_URL = 'wss://streamer.finance.yahoo.com/?version=2';

export function yahooStream(
  symbolOf: (raw: string) => string | undefined,
  family: 'stock' | 'spot' | 'fx',
): StreamFacet {
  return {
    caps: {
      channels: ['ticker'], markets: [family], push: true, unwatch: true,
      connKey: (spec) => JSON.stringify(['yahoo', spec.workspace ?? '']),
    },
    async connect({ specs, signal, openSocket, venue }) {
      if (!openSocket || !specs.length) throw new YahooError('Yahoo ticker requires a socket and topics', 'not-covered');
      const workspace = specs[0]?.workspace;
      const topics = new Map<string, Map<string, StreamSpec>>();
      // ticker 只需最新值。按 topic 合并，慢消费者的待发帧上限是有效订阅数。
      const pending = new Map<string, Extract<StreamFrame, { kind: 'frame' }>>();
      let wake: (() => void) | undefined;
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      let opened = false;
      let closed = false;
      let failure: Error | undefined;

      function symbolFor(spec: StreamSpec) {
        const symbol = symbolOf(spec.series.symbol);
        if (!symbol || spec.channel !== 'ticker' || spec.series.family !== family || spec.workspace !== workspace
          || spec.series.venue !== (venue ?? specs[0]?.series.venue))
          throw new YahooError('Unsupported Yahoo ticker subscription', 'not-covered');
        return symbol;
      }
      function subscribe(spec: StreamSpec) {
        if (closed) return;
        const symbol = symbolFor(spec);
        const entries = topics.get(symbol) ?? new Map<string, StreamSpec>();
        entries.set(spec.key, spec);
        const first = !topics.has(symbol);
        topics.set(symbol, entries);
        if (opened && first) send('subscribe', [symbol]);
      }
      signal.throwIfAborted();
      for (const spec of specs) subscribe(spec);
      const socket = await openSocket(STREAM_URL, { workspace });
      let resolve!: () => void;
      let reject!: (error: Error) => void;
      const ready = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });

      function abort() { finish(); }
      function finish(error?: Error) {
        if (closed) return;
        closed = true;
        failure = error;
        signal.removeEventListener('abort', abort);
        clearInterval(heartbeat);
        pending.clear();
        topics.clear();
        wake?.();
        if (heartbeat === undefined) reject(error ?? new Error('Yahoo socket closed before subscription'));
        socket.close();
      }
      function send(action: 'subscribe' | 'unsubscribe', symbols: string[]) {
        if (closed || !symbols.length) return;
        try { socket.send(JSON.stringify({ [action]: symbols })); }
        catch { finish(new Error('Yahoo socket send failed')); }
      }
      const refresh = () => send('subscribe', [...topics.keys()]);
      socket.onMessage((data) => {
        if (closed || !opened) return;
        const update = pricingOf(data);
        if (!update) return;
        const entries = topics.get(update.symbol);
        if (!entries) return;
        for (const [key, spec] of entries) {
          if (family === 'stock' && spec.session !== 'extended' && update.marketHours !== 1) continue;
          pending.set(key, { kind: 'frame', key, payload: update.ticker });
        }
        if (pending.size) wake?.();
      });
      socket.onClose(() => finish());
      socket.onError(() => finish(new Error('Yahoo ticker connection failed')));
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      socket.onOpen(() => {
        if (closed || opened) return;
        opened = true;
        refresh();
        if (closed) return;
        // 此协议没有单独的订阅确认，休市期间也可能没有首笔成交。
        heartbeat = setInterval(refresh, 15_000);
        resolve();
      });

      async function* frames(): AsyncGenerator<StreamFrame> {
        while (!closed) {
          const next = pending.values().next();
          if (next.done) {
            await new Promise<void>((resume) => { wake = resume; });
            wake = undefined;
          } else {
            pending.delete(next.value.key);
            yield next.value;
          }
        }
        if (failure) throw failure;
      }

      return {
        ready, subscribe, frames: frames(),
        unsubscribe(spec) {
          if (closed) return;
          const symbol = symbolFor(spec);
          const entries = topics.get(symbol);
          pending.delete(spec.key);
          if (!entries?.delete(spec.key) || entries.size) return;
          topics.delete(symbol);
          if (opened) send('unsubscribe', [symbol]);
        },
        async close() { finish(); },
      };
    },
  };
}
