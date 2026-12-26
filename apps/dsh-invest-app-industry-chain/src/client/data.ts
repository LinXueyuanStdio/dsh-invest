import { useEffect, useState, useMemo } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { type Feed, type Feeds, valid, latest, symbols } from '../shared/market.ts';
import { battery } from '../shared/chains.ts';

type Frame = NonNullable<ReturnType<InvestDataApi['scene']['peek']>>;
interface Snapshot<T> {
  value?: T;
  source?: string;
  state: 'loading' | 'ready' | 'stale' | 'error' | 'idle';
  asOf?: number;
}
type Params = Record<string, string | number>;

export function prewarm(data: InvestDataApi, id: Feed, params: Params, delay: number) {
  let off: (() => void) | undefined,
    closed = false;
  function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    off?.();
  }
  let timer = setTimeout(() => {
    if (document.hidden) return;
    try {
      const seed = data.scene.peek(id, params);
      if (seed && !seed.stale && valid(id, seed.data)) return;
      timer = setTimeout(stop, 21000);
      off = data.scene.subscribe(id, params, stop, stop);
      if (closed) off();
    } catch {
      stop();
    }
  }, delay);
  return stop;
}
export function warmOpening(data: InvestDataApi) {
  const release = [
    prewarm(data, 'chain:catalog', { chain: battery.id }, 1150),
    prewarm(data, 'chain:global', symbols(battery, true), 1650),
    prewarm(data, 'chain:quotes', symbols(battery), 1400),
    prewarm(data, 'chain:gfex', latest, 1900),
    prewarm(data, 'chain:shfe', {}, 2400),
  ];
  return () => release.forEach((fn) => fn());
}

// 缓存只从宿主读。同一请求失败可保留旧帧，切换主题或标的的当帧不能闪回另一份数据。
export function useFeed<K extends Feed>(data: InvestDataApi, id: K, params: Params | null, delay = 0) {
  const key = JSON.stringify(params);
  const request = useMemo(() => {
    const args = JSON.parse(key) as Params | null;
    const decode = (e: Frame): Snapshot<Feeds[K]> => {
      if (!valid(id, e.data)) return { state: 'error' };
      if (args?.chain && 'chain' in e.data && args.chain !== e.data.chain) return { state: 'error' };
      if (args?.venue && 'venue' in e.data && args.venue !== e.data.venue) return { state: 'error' };
      if (args?.ticker && 'ticker' in e.data && e.data.ticker !== args.ticker) return { state: 'error' };
      return { state: e.stale ? 'stale' : 'ready', value: e.data, source: e.source, asOf: e.asOf };
    };
    let seed: Snapshot<Feeds[K]> = { state: args ? 'loading' : 'idle' };
    try {
      const frame = args && data.scene.peek(id, args);
      if (frame) seed = decode(frame);
    } catch {
      /* 宿主缓存暂不可用，仍可等推送 */
    }
    return { args, seed, decode };
  }, [key, id, data]);
  const [update, setUpdate] = useState({ request, snap: request.seed });
  const [retry, bump] = useState<{ request: typeof request } | null>(null);
  useEffect(() => {
    const { args, seed, decode } = request;
    if (!args) return;
    let closed = false,
      received = false,
      off: (() => void) | undefined;
    let timeout: ReturnType<typeof setTimeout>;
    const accept = (snap: Snapshot<Feeds[K]>) => {
      if (closed) return;
      received = true;
      clearTimeout(timeout);
      setUpdate({ request, snap });
    };
    const fail = () => {
      if (closed) return;
      received = true;
      clearTimeout(timeout);
      setUpdate((prev) => {
        const old = prev.request === request ? prev.snap : seed;
        return { request, snap: { ...old, state: old.value ? 'stale' : 'error' } };
      });
    };
    const start = setTimeout(() => {
      timeout = setTimeout(() => fail(), 22000);
      try {
        off = data.scene.subscribe(
          id,
          args,
          (e) => {
            const next = decode(e);
            if (next.state === 'error') fail();
            else accept(next);
          },
          fail,
          (status) => {
            if ((received || seed.value) && (status === 'down' || status === 'retrying')) fail();
          },
        );
        if (retry?.request === request) data.scene.refresh(id, args);
        if (!seed.value)
          void data
            .ready?.()
            .then(() => {
              if (received || closed) return;
              const e = data.scene.peek(id, args);
              if (e) setUpdate({ request, snap: decode(e) });
            })
            .catch(() => {});
      } catch {
        fail();
      }
    }, delay);
    return () => {
      closed = true;
      clearTimeout(start);
      clearTimeout(timeout);
      off?.();
    };
  }, [data, id, request, retry, delay]);
  return { ...(request === update.request ? update.snap : request.seed), refresh: () => bump({ request }) };
}
