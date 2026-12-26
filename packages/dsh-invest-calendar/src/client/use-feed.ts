import { useEffect, useMemo, useRef, useState } from 'react';
import type { DatasetEvent, InvestDataApi } from 'dsh-invest/client/service';
import { feeds, validPayload, type Feed, type Payload } from '../scenes.ts';

interface Snapshot<K extends Feed> {
  params?: object;
  payload?: Payload<K>;
  status: 'loading' | 'failed' | 'missing' | 'stale' | 'ready';
}

export function useFeed<K extends Feed>(data: InvestDataApi | undefined, kind: K, active: boolean, from?: string, days?: number) {
  const [attempt, setAttempt] = useState(0);
  const lastAttempt = useRef(0);
  const { id, params: base } = feeds[kind];
  const params = useMemo(() => ({
    ...base, ...(from ? { from } : {}), ...(days === undefined ? {} : { days }),
  }), [base, from, days]);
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
    let stop: (() => void) | undefined;
    function fail(missing = false) {
      if (!live) return;
      clearTimeout(timeout);
      set(prev => ({ ...prev, status: prev.payload ? 'stale' : missing ? 'missing' : 'failed' }));
    }
    const timeout = setTimeout(fail, 12_000);
    function receive(frame: DatasetEvent) {
      if (!live) return;
      if (!validPayload(kind, frame.data)) return fail();
      received = true;
      clearTimeout(timeout);
      set({ params, payload: frame.data, status: frame.stale ? 'stale' : 'ready' });
    }
    set(prev => ({ params, payload: prev.params === params ? prev.payload : undefined, status: 'loading' }));
    try {
      const cached = data.scene.peek(id, params);
      // 同一订阅在宽限期内复用句柄，不一定会再发首帧。
      if (cached && !retry) receive(cached);
    } catch { /* 缓存缺席不影响新订阅。 */ }
    try {
      stop = data.scene.subscribe(id, params, receive,
        error => fail(error.code === 'no-provider' || error.code === 'not-covered' || error.code === 'unconfigured'),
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
  return { ...state, limited, retry: () => setAttempt(n => n + 1) };
}
