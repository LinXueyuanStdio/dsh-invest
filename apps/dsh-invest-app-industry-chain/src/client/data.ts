import { useEffect, useState, useMemo, useRef } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { type Feed, type Feeds, valid, latest, symbols } from '../shared/market.ts';
import { battery } from '../shared/chains.ts';

type Frame = NonNullable<ReturnType<InvestDataApi['scene']['peek']>>;
interface Snapshot<T> {
  value?: T;
  source?: string;
  state: 'loading' | 'ready' | 'stale' | 'error' | 'idle';
  asOf?: number;
  version?: number;
  degraded?: boolean;
  error?: string;
}
type Params = Record<string, string | number>;

function validFrame<K extends Feed>(id: K, args: Params, e: Frame): e is Frame & { data: Feeds[K] } {
  if ((e.version !== undefined && e.version !== 1) || !valid(id, e.data)) return false;
  if (args.chain && 'chain' in e.data && args.chain !== e.data.chain) return false;
  if (args.venue && 'venue' in e.data && args.venue !== e.data.venue) return false;
  if (args.ticker && 'ticker' in e.data && args.ticker !== e.data.ticker) return false;
  return true;
}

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
      if (seed && !seed.stale && validFrame(id, params, seed)) return;
    } catch {
      /* 缓存不可用时仍可预热 */
    }
    try {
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
  const key = JSON.stringify(params, Object.keys(params ?? {}).sort());
  const scene = data.scene;
  const request = useMemo(() => {
    const args = JSON.parse(key) as Params | null;
    const decode = (e: Frame): Snapshot<Feeds[K]> => {
      if (!args || !validFrame(id, args, e)) return { state: 'error' };
      return {
        state: e.stale ? 'stale' : 'ready', value: e.data, source: e.source, asOf: e.asOf,
        version: e.version, degraded: e.degraded,
      };
    };
    let seed: Snapshot<Feeds[K]> = { state: args ? 'loading' : 'idle' };
    try {
      const frame = args && scene.peek(id, args);
      if (frame) {
        const cached = decode(frame);
        if (cached.value) seed = cached;
      }
    } catch {
      /* 宿主缓存暂不可用，仍可等推送 */
    }
    return { args, seed, decode };
  }, [key, id, data, scene]);
  const [update, setUpdate] = useState({ request, snap: request.seed });
  const [retry, bump] = useState<{ request: typeof request } | null>(null);
  const current = request === update.request ? update.snap : request.seed;
  const currentRef = useRef(current);
  currentRef.current = current;
  useEffect(() => {
    const { args, decode } = request;
    if (!args) return;
    let closed = false,
      received = false,
      off: (() => void) | undefined;
    let latest = currentRef.current;
    let timeout: ReturnType<typeof setTimeout>;
    const accept = (snap: Snapshot<Feeds[K]>) => {
      if (closed) return;
      latest = snap;
      clearTimeout(timeout);
      setUpdate({ request, snap });
    };
    const fail = (error = 'unavailable') => {
      accept({ ...latest, state: latest.value ? 'stale' : 'error', error });
    };
    if (!latest.value && latest.state === 'error') accept(request.seed);
    const restore = () => {
      if (closed || received || latest.value) return;
      const frame = scene.peek(id, args);
      if (!frame) return;
      const cached = decode(frame);
      if (!cached.value) return;
      accept(latest.error ? { ...cached, state: 'stale', error: latest.error } : cached);
    };
    const start = setTimeout(() => {
      timeout = setTimeout(() => fail('timeout'), 22000);
      try {
        off = scene.subscribe(
          id,
          args,
          (e) => {
            if (closed || (e.stale && latest.asOf !== undefined && e.asOf < latest.asOf)) return;
            const next = decode(e);
            if (next.state === 'error') return fail('malformed');
            received = true;
            accept(next);
          },
          (error) => fail(error.code),
          (status) => {
            if (status === 'down' || status === 'retrying') fail(status);
          },
        );
        if (retry?.request === request) scene.refresh(id, args);
      } catch {
        fail();
      }
      try { restore(); } catch { /* 还可等持久化恢复 */ }
      if (!received && !latest.value) {
        try { void data.ready?.().then(restore).catch(() => {}); } catch { /* 保留订阅 */ }
      }
    }, delay);
    return () => {
      closed = true;
      clearTimeout(start);
      clearTimeout(timeout);
      off?.();
    };
  }, [data, scene, id, request, retry, delay]);
  return { ...current, refresh: () => bump({ request }) };
}
