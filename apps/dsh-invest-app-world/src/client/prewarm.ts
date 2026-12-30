import type { InvestDataApi } from 'dsh-invest/client/service';
import { WORLD_TOUR_SCENES } from './tour.ts';
import { usableFrame } from './frame.ts';

export function snapshotParams(indicator: string, year: string | null = null) {
  return { indicator, source: '2', ...(year === null ? {} : { year }) };
}

/** 只借用核心的共享订阅和缓存。首帧、错误、超时、离开页面均释放预热监听器。 */
export function warmDataset(data: InvestDataApi, id: string, params: unknown, delay: number) {
  let off: (() => void) | undefined;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    off?.();
  };
  let timer = setTimeout(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const frame = data.scene.peek(id, params);
      if (frame && !frame.stale && usableFrame(id, params, frame)) return;
    } catch { /* 缓存不可用时仍订阅 */ }
    try {
      timer = setTimeout(stop, 15_000);
      off = data.scene.subscribe(id, params, stop, stop);
      if (stopped) off(); // 有些宿主同步回放
    } catch { stop(); }
  }, delay);
  return stop;
}

/** 等工作台启动后只预热世界首页必需的三份公开数据，不预取整套指标或用户档案。 */
export function warmOpening(data: InvestDataApi) {
  const release = [
    warmDataset(data, 'world:boundaries', {}, 1200),
    warmDataset(data, 'world:countries', {}, 1200),
    warmDataset(data, 'world:snapshot', snapshotParams(WORLD_TOUR_SCENES[0]!.indicator), 1400),
  ];
  return () => { for (const stop of release) stop(); };
}
