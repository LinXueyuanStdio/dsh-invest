import { useEffect, useState } from 'react';
import type { DatasetEvent, InvestDataApi } from 'dsh-invest/client/service';
import { isSeries, sceneId, type Point, type Range } from '../shared/sentiment.ts';

type Notice = 'missing' | 'offline' | 'failed' | 'waiting';
interface View {
  points?: Point[];
  frame?: DatasetEvent;
  notice?: Notice;
  loading?: boolean;
}

// 同一请求可以保留旧帧。切换天数时由页面用 key 重建订阅，绝不混用不同范围。
export function useSentiment(data: InvestDataApi | undefined, range: Range) {
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<View>({ loading: true });
  useEffect(() => {
    const scene = data?.scene;
    if (!scene?.subscribe) {
      setView({ notice: 'missing' });
      return;
    }
    const params = { limit: Number(range) };
    let closed = false;
    let delivered = false;
    let off: (() => void) | undefined;
    const fail = (notice: Notice) => {
      if (closed) return;
      clearTimeout(timer);
      setView(previous => ({ ...previous, loading: false, notice }));
    };
    const timer = setTimeout(() => fail('waiting'), 12_000);
    const accept = (frame: DatasetEvent, cached = false) => {
      if (closed || (frame.version !== undefined && frame.version !== 1) || !isSeries(frame.data)) {
        if (!cached) fail('failed');
        return;
      }
      if (!cached) {
        delivered = true;
        clearTimeout(timer);
      }
      const points = frame.data.points;
      setView(previous => {
        if (previous.frame && frame.asOf < previous.frame.asOf) return previous;
        if (cached) return { ...previous, points, frame };
        return { points, frame };
      });
    };
    // 订阅可能复用已有句柄。缓存恢复与首帧并行，迟到的恢复不能覆盖实时结果。
    const restore = () => {
      if (closed || delivered) return;
      const frame = scene.peek?.(sceneId, params);
      if (frame) accept(frame, true);
    };
    setView(previous => ({ ...previous, loading: true, notice: undefined }));
    try {
      off = scene.subscribe(sceneId, params, frame => accept(frame),
        error => fail(['no-provider', 'not-covered', 'unconfigured'].includes(error.code) ? 'missing' : 'failed'),
        status => { if (status === 'down' || status === 'retrying') fail('offline'); });
      if (attempt) scene.refresh(sceneId, params);
    } catch {
      fail('failed');
    }
    try {
      restore();
      void data?.ready?.().then(restore).catch(() => {});
    } catch { /* 缓存不可用时仍等推送。 */ }
    return () => {
      closed = true;
      clearTimeout(timer);
      off?.();
    };
  }, [data, range, attempt]);
  return { ...view, refresh: () => setAttempt(n => n + 1) };
}
