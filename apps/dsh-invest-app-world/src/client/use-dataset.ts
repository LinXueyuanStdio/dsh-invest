/**
 * 把 `ctx.invest.data` 的 dataset 推送折成世界页可直接用的状态。
 *
 * 只订阅一次、先吃缓存、首帧超时报可重试错误、旧值不抹掉、不可见即退订。
 * 与行情页同一条纪律；这里额外保留「上一份值」以便切换指标时地球不用先闪白。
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
  /** 最近一次成功值；请求新身份时可能还是上一份，`identity` 标出它是谁。 */
  readonly value?: T;
  readonly identity: string;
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
  asOf?: number;
  stale: boolean;
  cached: boolean;
  error?: DatasetErrorView;
}

interface FrameLike {
  readonly data: unknown;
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

/** 订阅身份的稳定字符串；页面用它判断 `view.value` 是不是当前请求的旧帧。 */
export function requestIdentityOf(dataset: string, params: unknown): string {
  return identityOf(dataset, params);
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

function frameValue<T>(frame: FrameLike): T | null {
  return frame.data === null || frame.data === undefined ? null : frame.data as T;
}

/**
 * 订阅一条 dataset。id / params 变化就是另一条订阅；旧值会保留，直到新帧到达。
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
    readonly enabled?: boolean;
    readonly active?: boolean;
    readonly nonce?: number;
    /** 首帧等待上限；World Bank 的全球横截面与国家画像可以明显慢于行情。 */
    readonly timeoutMs?: number;
  } = {},
): DatasetView<T> {
  const enabled = options.enabled !== false;
  const active = options.active !== false;
  const identity = identityOf(id, params);
  const nonce = options.nonce ?? 0;
  const timeoutMs = options.timeoutMs ?? FIRST_FRAME_TIMEOUT_MS;
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const requestKeyRef = useRef(identity);
  requestKeyRef.current = identity;
  const [generation, setGeneration] = useState(0);
  const [state, setState] = useState<State<T>>(() => {
    if (!enabled || !active) {
      return { status: 'loading', identity: '', stale: false, cached: false };
    }
    try {
      const event = data.peek(id, params);
      if (event !== undefined) {
        const value = frameValue<T>(event);
        return value === null
          ? { status: 'empty', identity, stale: false, cached: true }
          : {
            status: 'ready',
            value,
            identity,
            asOf: typeof event.asOf === 'number' ? event.asOf : Date.now(),
            stale: event.stale === true,
            cached: true,
          };
      }
    } catch {
      /* 旧数据读不到就当没有 */
    }
    return { status: 'loading', identity: '', stale: false, cached: false };
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const retry = useCallback(() => {
    setState((current) => ({ ...current, status: 'loading', error: undefined }));
    setGeneration((one) => one + 1);
  }, []);

  useEffect(() => {
    if (!enabled || !active) return undefined;
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const currentIdentity = identityOf(id, paramsRef.current);
    const settle = (next: State<T>): void => {
      if (closed) return;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      stateRef.current = next;
      setState(next);
    };
    const keepPrevious = (): State<T> => {
      const previous = stateRef.current;
      return previous.value !== undefined
        ? { ...previous, status: 'loading', stale: true, cached: false, error: undefined }
        : { status: 'loading', identity: currentIdentity, stale: false, cached: false };
    };
    const seeded = (() => {
      try {
        const event = data.peek(id, paramsRef.current);
        if (event === undefined) return undefined;
        const value = frameValue<T>(event);
        return value === null
          ? { status: 'empty' as const, identity: currentIdentity, stale: false, cached: true }
          : {
            status: 'ready' as const,
            value,
            identity: currentIdentity,
            asOf: typeof event.asOf === 'number' ? event.asOf : Date.now(),
            stale: event.stale === true,
            cached: true,
          };
      } catch {
        return undefined;
      }
    })();

    if (seeded !== undefined) {
      settle(seeded);
    } else {
      const previous = stateRef.current;
      if (previous.identity === currentIdentity && previous.status === 'ready') {
        // 同一身份的显式重订：画面不退回加载态。
      } else if (previous.value !== undefined) {
        settle(keepPrevious());
      } else {
        settle({ status: 'loading', identity: currentIdentity, stale: false, cached: false });
      }
    }

    if (seeded === undefined && typeof data.ready === 'function') {
      void data.ready().then(() => {
        if (closed) return;
        if (stateRef.current.identity === currentIdentity && stateRef.current.status === 'ready') return;
        try {
          const event = data.peek(id, paramsRef.current);
          if (event === undefined) return;
          const value = frameValue<T>(event);
          settle(value === null
            ? { status: 'empty', identity: currentIdentity, stale: false, cached: true }
            : {
              status: 'ready',
              value,
              identity: currentIdentity,
              asOf: typeof event.asOf === 'number' ? event.asOf : Date.now(),
              stale: event.stale === true,
              cached: true,
            });
        } catch {
          /* 缓存恢复失败不影响订阅 */
        }
      });
    }

    timer = setTimeout(() => {
      timer = undefined;
      if (stateRef.current.identity === currentIdentity && stateRef.current.status !== 'loading') return;
      setState((previous) => {
        const next: State<T> = {
          ...previous,
          status: 'error',
          error: { code: 'timeout', message: `dataset 在 ${Math.round(timeoutMs / 1000)} 秒内没有发出第一帧` },
        };
        stateRef.current = next;
        return next;
      });
    }, timeoutMs);

    let off: (() => void) | undefined;
    try {
      off = data.subscribe(
        id,
        paramsRef.current,
        (frame) => {
          const value = frameValue<T>(frame);
          settle(value === null
            ? { status: 'empty', identity: currentIdentity, stale: false, cached: false }
            : {
              status: 'ready',
              value,
              identity: currentIdentity,
              asOf: typeof frame.asOf === 'number' ? frame.asOf : Date.now(),
              stale: frame.stale === true,
              cached: false,
            });
        },
        (error) => {
          if (closed) return;
          const previous = stateRef.current;
          if (previous.value !== undefined) {
            settle({ ...previous, status: 'ready', stale: true, error: failureOf(error) });
            return;
          }
          settle({
            status: 'error',
            identity: currentIdentity,
            stale: false,
            cached: false,
            error: failureOf(error),
          });
        },
        (status) => {
          if (closed) return;
          if (status === 'down' || status === 'retrying') {
            const previous = stateRef.current;
            if (previous.status === 'ready') settle({ ...previous, stale: true });
            else if (status === 'down' && previous.status === 'loading') {
              settle({
                status: 'error',
                identity: currentIdentity,
                stale: false,
                cached: false,
                error: { code: 'down', message: 'dataset 订阅已断开' },
              });
            }
          }
        },
      );
    } catch (error) {
      settle({
        status: 'error',
        identity: currentIdentity,
        stale: false,
        cached: false,
        error: failureOf(error),
      });
    }

    return () => {
      closed = true;
      if (timer !== undefined) clearTimeout(timer);
      try {
        off?.();
      } catch {
        /* 退订失败不应拖垮页面卸载 */
      }
    };
    // identity 覆盖 params 的内容；params 对象本身不参与依赖，避免每次渲染重订。
  }, [data, id, identity, enabled, active, generation, nonce, retry, timeoutMs]);

  return useMemo(() => ({
    status: state.status,
    ...(state.value === undefined ? {} : { value: state.value }),
    identity: state.identity,
    ...(state.asOf === undefined ? {} : { asOf: state.asOf }),
    stale: state.stale,
    cached: state.cached,
    ...(state.error === undefined ? {} : { error: state.error }),
    retry,
  }), [state, retry]);
}
