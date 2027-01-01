import { useEffect, useMemo, useRef, useState } from 'react';
import type { DatasetEvent, InvestDataApi } from 'dsh-invest/client/service';
import { feeds, validPayload, type Feed, type Payload } from '../scenes.ts';

interface Snapshot<K extends Feed> {
  params?: object;
  payload?: Payload<K>;
  asOf?: number;
  source?: string;
  status: 'loading' | 'failed' | 'unconfigured' | 'missing' | 'stale' | 'ready';
}

export function useFeed<K extends Feed>(data: InvestDataApi | undefined, kind: K, active: boolean, from?: string, days?: number) {
  const [attempt, setAttempt] = useState(0);
  const lastAttempt = useRef(0);
  const { id, params: base } = feeds[kind];
  const params = useMemo(() => ({
    ...base, ...(from ? { from } : {}), ...(days === undefined ? {} : { days }),
  }), [base, from, days, data]);
  const [snapshot, set] = useState<Snapshot<K>>({ status: 'loading' });
  // 同一窗口断线可以显示旧值。翻周后旧窗口的空表和记录都不能当作当前首帧。
  const state: Snapshot<K> = snapshot.params === params ? snapshot : { status: 'loading' };
  useEffect(() => {
    if (!active) return;
    if (!data?.scene) {
      set({ params, status: 'failed' });
      return;
    }
    const retry = attempt !== lastAttempt.current;
    lastAttempt.current = attempt;
    let live = true;
    let received = false;
    let failed = false;
    let stop: (() => void) | undefined;
    function fail(code?: string) {
      if (!live) return;
      failed = true;
      clearTimeout(timeout);
      if (code === 'unconfigured') {
        // 缺凭据时不能用旧缓存或后续的断线通知覆盖配置入口。
        received = true;
        set({ params, status: 'unconfigured' });
        return;
      }
      const missing = code === 'no-provider' || code === 'not-covered';
      set(prev => prev.params === params && prev.status === 'unconfigured' && !code ? prev
        : { ...prev, status: prev.payload ? 'stale' : missing ? 'missing' : 'failed' });
    }
    const timeout = setTimeout(fail, 12_000);
    function receive(frame: DatasetEvent, cached = false) {
      if (!live) return;
      const payload = frame.data;
      if (!validPayload(kind, payload)) {
        if (!cached) fail();
        return;
      }
      received = true;
      clearTimeout(timeout);
      const stale = frame.stale || (cached && failed);
      set(prev => {
        if (prev.params === params && prev.asOf !== undefined && (cached || stale) && frame.asOf < prev.asOf) {
          return prev;
        }
        return { params, payload, source: frame.source, status: stale ? 'stale' : 'ready', asOf: frame.asOf };
      });
    }
    set(prev => prev.params === params && prev.payload ? { ...prev, status: 'stale' } : { params, status: 'loading' });
    const seed = () => {
      if (!live || received || retry) return;
      try {
        const cached = data.scene.peek(id, params);
        if (cached) receive(cached, true);
      } catch { /* 缓存缺席不影响新订阅。 */ }
    };
    seed();
    if (!received && !retry) {
      try { void data.ready?.().then(seed, () => {}); } catch { /* 仍能订阅。 */ }
    }
    try {
      stop = data.scene.subscribe(id, params, receive,
        error => fail(error.code),
        status => { if (status === 'down' || (received && status === 'retrying')) fail(); });
      if (retry) data.scene.refresh(id, params);
    } catch { fail(); }
    return () => {
      live = false;
      clearTimeout(timeout);
      stop?.();
    };
  }, [active, attempt, data, id, kind, params]);
  const count = state.payload?.rows.length ?? 0;
  const limited = state.payload?.partial || (state.payload?.count ?? 0) > count || (kind === 'macro' && count === feeds.macro.params.limit);
  return { ...state, query: params, limited, retry: () => setAttempt(n => n + 1) };
}
