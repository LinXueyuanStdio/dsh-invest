/**
 * 把 `ctx.invest.data` 的推送折成页面的四态。
 *
 * 四条纪律（与首页卡片一致）：
 *
 * 1. **只订阅一次**：`data.subscribe` 返回的句柄在卸载时调用；`retry` 换一个
 *    nonce 重新订阅，而不是在旧句柄上反复 `refresh`（down 之后刷新不一定能复活）。
 * 2. **先吃 `peek`**：页面切换回来时 store 里可能已有上一帧，先画出来，避免
 *    「明明有数据却先闪加载」。
 * 3. **没有帧要说出来**：12s 没收到第一帧就转 error 并给 `retry`；订阅**不**拆，
 *    下一帧到达时自己恢复。
 * 4. **不自己缓存、不轮询、不读 HTTP**：数据只有推送。
 *
 * @module dsh-invest-market/client/use-dataset
 */

import { useCallback, useEffect, useState } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';

/** 第一帧的等待上限。 */
export const FIRST_FRAME_TIMEOUT_MS = 12_000;

/** 一条 dataset 的视图状态。 */
export type DatasetState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly value: T; readonly asOf: number; readonly stale: boolean }
  | { readonly status: 'empty' }
  | { readonly status: 'error'; readonly code: string; readonly message: string; readonly retry: () => void };

/** 一帧推送（与核心 `DatasetEvent` 结构相同，不 import 值）。 */
interface Frame {
  readonly data: unknown;
  readonly asOf: number;
  readonly stale?: true;
}

/** 把一帧折成 ready/empty。 */
function frameState<T>(frame: Frame): DatasetState<T> {
  if (frame.data === null || frame.data === undefined) return { status: 'empty' };
  const asOf = typeof frame.asOf === 'number' && Number.isFinite(frame.asOf) ? frame.asOf : Date.now();
  return {
    status: 'ready',
    value: frame.data as T,
    asOf,
    stale: frame.stale === true,
  };
}

/** 把任意失败折成 code/message。 */
function errorState<T>(error: unknown, retry: () => void): DatasetState<T> {
  if (typeof error === 'object' && error !== null) {
    const record = error as Readonly<Record<string, unknown>>;
    const code = typeof record['code'] === 'string' && record['code'] !== '' ? record['code'] : 'unknown';
    const message = typeof record['message'] === 'string' && record['message'] !== ''
      ? record['message']
      : code;
    return { status: 'error', code, message, retry };
  }
  if (typeof error === 'string' && error !== '') return { status: 'error', code: 'unknown', message: error, retry };
  return { status: 'error', code: 'unknown', message: String(error), retry };
}

/** 稳定的参数键：键序无关；只用于决定要不要重订阅。 */
function paramsKey(params: Readonly<Record<string, unknown>> | undefined): string {
  if (params === undefined) return '{}';
  const keys = Object.keys(params).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${JSON.stringify(params[key] ?? null)}`).join(',')}}`;
}

/**
 * 订阅一条 dataset。
 * @param data - 浏览器数据面。
 * @param id - `<plugin>:<local>` 的 dataset id。
 * @param params - 参数；缺省 `{}`。
 * @param nonce - 外部刷新信号；变化时重新订阅。
 * @returns 四态 + `retry`。
 */
export function useDataset<T>(
  data: InvestDataApi,
  id: string,
  params?: Readonly<Record<string, unknown>>,
  nonce = 0,
): DatasetState<T> {
  const key = paramsKey(params);
  const [state, setState] = useState<DatasetState<T>>({ status: 'loading' });
  const [generation, setGeneration] = useState(0);

  const retry = useCallback(() => {
    setGeneration((one) => one + 1);
  }, []);

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const settle = (next: DatasetState<T>): void => {
      if (closed) return;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      setState(next);
    };

    // 先吃 store 里已有的那一帧；没有才进入 loading。
    let seeded = false;
    try {
      const event = data.peek(id, params ?? {});
      if (event !== undefined) {
        settle(frameState<T>({
          data: event.data,
          asOf: event.asOf,
          ...(event.stale === true ? { stale: true as const } : {}),
        }));
        seeded = true;
      }
    } catch {
      /* peek 是缓存读；失败只当没有旧帧 */
    }
    if (!seeded) {
      setState({ status: 'loading' });
      timer = setTimeout(() => {
        timer = undefined;
        // 订阅不拆：下一帧到达时 onData 会覆盖这个 error。
        setState((prev) => (prev.status === 'loading' ? errorState<T>(
          { code: 'timeout', message: 'dataset 在 12s 内没有发出第一帧' },
          retry,
        ) : prev));
      }, FIRST_FRAME_TIMEOUT_MS);
    }

    const off = data.subscribe(
      id,
      params ?? {},
      (frame) => { settle(frameState<T>(frame)); },
      (error) => { settle(errorState<T>(error, retry)); },
      (status) => {
        if (closed) return;
        if (status === 'down') {
          setState((prev) => (prev.status === 'ready' ? prev : errorState<T>(
            { code: 'down', message: 'dataset 订阅已断开' },
            retry,
          )));
        }
      },
    );

    return () => {
      closed = true;
      if (timer !== undefined) clearTimeout(timer);
      off();
    };
    // `key` 覆盖 params 的内容；params 对象本身不参与依赖，避免每次渲染重订阅。
  }, [data, id, key, nonce, generation, retry]);

  return state;
}
