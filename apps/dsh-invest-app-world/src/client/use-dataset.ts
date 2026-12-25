/**
 * 把 `ctx.invest.data` 的 dataset 推送折成世界页可直接用的状态。
 *
 * 只有同一请求可以沿用旧帧。不同国家、指标、年份的失败绝不能折成旧请求的成功。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';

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
  readonly asOf?: number;
  readonly stale: boolean;
  readonly cached: boolean;
  readonly error?: DatasetErrorView;
  readonly retry: () => void;
}

interface State<T> {
  status: DatasetView<T>['status'];
  value?: T;
  identity: string;
  source?: string;
  asOf?: number;
  stale: boolean;
  cached: boolean;
  error?: DatasetErrorView;
}

interface FrameLike {
  readonly data: unknown;
  readonly source?: string;
  readonly asOf?: number;
  readonly stale?: true;
}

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

function identityOf(dataset: string, params: unknown): string {
  return `${dataset}\u0000${stableParams(params)}`;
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

function frameState<T>(identity: string, frame: FrameLike, cached: boolean): State<T> {
  if (frame.data == null) return { status: 'empty', identity, stale: false, cached };
  return {
    status: 'ready', identity, value: frame.data as T, asOf: frame.asOf ?? Date.now(),
    source: frame.source, stale: frame.stale === true, cached,
  };
}

/**
 * 订阅一条 dataset。id / params 变化就是另一条订阅；新请求只使用自己的缓存与推送。
 * @param data - 浏览器数据面。
 * @param id - dataset id。
 * @param params - 参数（键序无关）。
 * @param options - `enabled`、`active` 与重订阅 nonce。
 * @returns 视图状态。
 */
export function useDataset<T>(
  data: InvestDataApi,
  id: string,
  params: unknown = {},
  options: {
    readonly scene?: boolean;
    readonly enabled?: boolean;
    readonly active?: boolean;
    readonly nonce?: number;
    /** 首帧等待上限；World Bank 的全球横截面与国家画像可以明显慢于行情。 */
    readonly timeoutMs?: number;
  } = {},
): DatasetView<T> {
  const enabled = options.enabled !== false;
  const active = options.active !== false;
  const port = options.scene ? data.scene : data;
  const identity = identityOf(options.scene ? 'scene:' + id : id, params);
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
        const frame = port.peek(id, paramsRef.current);
        if (frame) return frameState<T>(identity, frame, true);
      } catch { /* 缓存不可用时以订阅为准 */ }
    }
    return { status: 'loading', identity, stale: false, cached: false };
  }, [data, port, id, identity, enabled, active]);
  const [state, setState] = useState(seed);
  const current = state.identity === identity ? state : seed;
  const currentRef = useRef(current);
  currentRef.current = current;

  useEffect(() => {
    if (!enabled || !active) {
      // 停订期间不能保证时效。保留同一请求的最后一帧供离线浏览，等宿主确认后再恢复。
      setState(previous => previous.identity === identity && previous.value !== undefined
        ? { ...previous, stale: true, cached: true } : seed);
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
      setState(next);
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
        code: 'timeout', message: `dataset 在 ${Math.round(timeoutMs / 1000)} 秒内没有发出第一帧`,
      }), timeoutMs);
    }
    if (latest.value === undefined && data.ready) {
      void data.ready().then(() => {
        if (closed || received) return;
        const event = port.peek(id, args);
        if (!event) return;
        const restored = frameState<T>(identity, event, true);
        if (latest.status === 'error') {
          if (restored.value !== undefined) update({ ...restored, stale: true, error: latest.error });
        } else {
          update(restored);
        }
      }).catch(() => { /* 缓存恢复失败不影响订阅 */ });
    }
    try {
      off = port.subscribe(id, args, frame => {
        received = true;
        update(frameState<T>(identity, frame, false));
      }, fail, status => {
        if (status === 'down') fail({ code: 'down', message: 'dataset 订阅已断开' });
        else if (status === 'retrying' && latest.value !== undefined) update({ ...latest, stale: true });
      });
      // 账本在退订宽限期内复用原句柄，仅重订不会触发重读。
      if (refresh) port.refresh(id, args);
    } catch (error) {
      fail(error);
    }
    return () => {
      closed = true;
      clearTimeout(timer);
      try { off?.(); } catch { /* 退订失败不影响卸载 */ }
    };
  }, [data, port, id, identity, enabled, active, generation, nonce, timeoutMs, seed]);

  return useMemo(() => ({ ...current, retry }), [current, retry]);
}
