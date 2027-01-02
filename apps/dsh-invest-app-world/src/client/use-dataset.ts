/**
 * 把 `ctx.invest.data` 的 scene 推送折成世界页可直接用的状态。
 *
 * 只有同一请求可以沿用旧帧。不同国家、指标、年份的失败绝不能折成旧请求的成功。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DatasetEvent, InvestDataApi } from 'dsh-invest/client/service';
import { usableFrame } from './frame.ts';

export const FIRST_FRAME_TIMEOUT_MS = 12_000;

export interface DatasetErrorView {
  readonly code: string;
  readonly message: string;
}

export interface DatasetView<T> {
  readonly status: 'loading' | 'ready' | 'empty' | 'error';
  /** 只返回当前请求的值。 */
  readonly value?: T;
  readonly identity: string;
  readonly source?: string;
  readonly version?: number;
  readonly degraded?: boolean;
  readonly asOf?: number;
  readonly stale: boolean;
  readonly cached: boolean;
  readonly error?: DatasetErrorView;
  readonly retry: () => void;
}

type State<T> = Omit<DatasetView<T>, 'retry'>;

function stableParams(params: unknown): string {
  if (params === undefined || params === null) return '{}';
  try {
    return JSON.stringify(params, (_key, value: unknown) => {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
      const record = value as Record<string, unknown>;
      return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
    });
  } catch {
    return '{}';
  }
}

function identityOf(scene: string, params: unknown): string {
  return `${scene}\u0000${stableParams(params)}`;
}

function failureOf(error: unknown): DatasetErrorView {
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>;
    const code = typeof record['code'] === 'string' && record['code'] !== '' ? record['code'] : 'unknown';
    const message = typeof record['message'] === 'string' && record['message'] !== ''
      ? record['message']
      : code;
    return { code, message };
  }
  if (typeof error === 'string') return { code: 'unknown', message: error };
  return { code: 'unknown', message: String(error) };
}

function frameState<T>(identity: string, frame: DatasetEvent, cached: boolean): State<T> {
  return {
    status: 'ready', identity, value: frame.data as T, asOf: frame.asOf,
    version: frame.version, degraded: frame.degraded,
    source: frame.source, stale: frame.stale === true, cached,
  };
}

/**
 * 订阅一条 scene。id / params 变化就是另一条订阅；新请求只使用自己的缓存与推送。
 * @param data - 浏览器数据面。
 * @param id - scene id。
 * @param params - 参数（键序无关）。
 * @param options - `enabled`、`active` 与重订阅 nonce。
 * @returns 视图状态。
 */
export function useDataset<T>(
  data: InvestDataApi,
  id: string,
  params: unknown = {},
  options: {
    readonly enabled?: boolean;
    readonly active?: boolean;
    readonly nonce?: number;
    /** 首帧等待上限；World Bank 的全球横截面与国家画像可以明显慢于行情。 */
    readonly timeoutMs?: number;
  } = {},
): DatasetView<T> {
  const enabled = options.enabled !== false;
  const active = options.active !== false;
  const scene = data.scene;
  const identity = identityOf(id, params);
  const nonce = options.nonce ?? 0;
  const timeoutMs = options.timeoutMs ?? FIRST_FRAME_TIMEOUT_MS;
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const [generation, setGeneration] = useState(0);
  const refreshKey = useRef<string | null>(null);
  const retry = useCallback(() => {
    refreshKey.current = identity;
    setGeneration(one => one + 1);
  }, [identity]);

  // 切换请求的第一帧就同步读取预热结果，不等 effect，也不把旧值交给新指标。
  const seed = useMemo<State<T>>(() => {
    if (enabled && active) {
      try {
        const frame = scene.peek(id, paramsRef.current);
        if (frame && usableFrame(id, paramsRef.current, frame)) return frameState<T>(identity, frame, true);
      } catch { /* 缓存不可用时以订阅为准 */ }
    }
    return { status: 'loading', identity, stale: false, cached: false };
  }, [data, scene, id, identity, enabled, active]);
  const [state, setState] = useState({ data, scene, view: seed });
  const current = state.data === data && state.scene === scene && state.view.identity === identity ? state.view : seed;
  const currentRef = useRef(current);
  currentRef.current = current;

  useEffect(() => {
    if (!enabled || !active) {
      // 停订期间不能保证时效。保留同一请求的最后一帧供离线浏览，等宿主确认后再恢复。
      const previous = currentRef.current;
      setState({ data, scene, view: previous.value !== undefined
        ? { ...previous, stale: true, cached: true } : seed });
      return;
    }
    const args = paramsRef.current;
    const refresh = refreshKey.current === identity;
    refreshKey.current = null;
    let closed = false;
    let received = false;
    let off: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latest = currentRef.current;
    const update = (next: State<T>) => {
      if (closed) return;
      clearTimeout(timer);
      latest = next;
      setState({ data, scene, view: next });
    };
    const fail = (error: unknown) => {
      update(latest.value !== undefined
        ? { ...latest, status: 'ready', stale: true, error: failureOf(error) }
        : { status: 'error', identity, stale: false, cached: false, error: failureOf(error) });
    };
    if (latest === seed || latest.value === undefined ||
      (latest.stale && seed.value !== undefined && (seed.asOf ?? 0) > (latest.asOf ?? 0))) {
      update(seed);
    }
    if (latest.status === 'loading') {
      timer = setTimeout(() => fail({
        code: 'timeout', message: `scene 在 ${Math.round(timeoutMs / 1000)} 秒内没有发出第一帧`,
      }), timeoutMs);
    }
    try {
      off = scene.subscribe(id, args, frame => {
        if (closed || (frame.stale && latest.asOf !== undefined && frame.asOf < latest.asOf)) return;
        if (!usableFrame(id, args, frame)) {
          fail({ code: 'malformed', message: 'Invalid scene frame' });
          return;
        }
        received = true;
        update(frameState<T>(identity, frame, false));
      }, fail, status => {
        if (status === 'down') fail({ code: 'down', message: 'scene 订阅已断开' });
        else if (status === 'retrying' && latest.value !== undefined) update({ ...latest, stale: true });
      });
      // 账本在退订宽限期内复用原句柄，仅重订不会触发重读。
      if (refresh) scene.refresh(id, args);
    } catch (error) {
      fail(error);
    }
    // 预热和正式订阅共用句柄，渲染后到订阅前的帧不会再次推送。
    const restore = () => {
      if (closed || received || latest.value !== undefined) return;
      const frame = scene.peek(id, args);
      if (!frame || !usableFrame(id, args, frame)) return;
      const restored = frameState<T>(identity, frame, true);
      update(latest.status === 'error' ? { ...restored, stale: true, error: latest.error } : restored);
    };
    try { restore(); } catch { /* 仍可等待持久化恢复 */ }
    if (!received && latest.value === undefined) {
      try { void data.ready?.().then(restore).catch(() => {}); } catch { /* 订阅保持有效 */ }
    }
    return () => {
      closed = true;
      clearTimeout(timer);
      try { off?.(); } catch { /* 退订失败不影响卸载 */ }
    };
  }, [data, scene, id, identity, enabled, active, generation, nonce, timeoutMs, seed]);

  return useMemo(() => ({ ...current, retry }), [current, retry]);
}
