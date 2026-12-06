/**
 * 内置卡片共用的取数钩子。
 *
 * 卡片只拿到页面注入的数据端口(场景已解析),所以这里不做 provider 选择,也不读
 * 全局状态:订阅、退订、重试都在组件自己的生命周期里。`active` 为假(页面不可见/
 * 卡片停用)时立刻退订 —— 一张看不见的卡不该占一条推送。
 *
 * @module dsh-invest-canvas/client/cards/hooks
 */

import { useEffect, useState } from 'react';
import type {
  CanvasCardData,
  CanvasCardProps,
  CanvasQuote,
  CanvasResolvedSubscription,
} from '../card-contract.ts';

/** 订阅一份 dataset,返回卡片用的四态。 */
export function useDatasetData(props: CanvasCardProps): CanvasCardData {
  const resolved = props.resolved;
  const key = resolved === undefined
    ? ''
    : JSON.stringify([resolved.id, resolved.params ?? null]);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<CanvasCardData>(
    resolved === undefined ? { status: 'idle' } : { status: 'loading' },
  );

  useEffect(() => {
    if (resolved === undefined) {
      setState({ status: 'idle' });
      return undefined;
    }
    if (!props.active) {
      setState({ status: 'loading' });
      return undefined;
    }
    let alive = true;
    setState({ status: 'loading' });
    const retry = (): void => { setAttempt((value) => value + 1); };
    const off = props.data.subscribe(
      resolved.id,
      resolved.params,
      (value, meta) => {
        if (!alive) return;
        if (value === null || value === undefined) {
          setState({ status: 'empty' });
          return;
        }
        setState({
          status: 'ready',
          value,
          asOf: typeof meta.asOf === 'number' ? meta.asOf : Date.now(),
          ...(meta.stale === true ? { stale: true as const } : {}),
          ...(typeof meta.source === 'string' ? { source: meta.source } : {}),
        });
      },
      (code, message) => {
        if (!alive) return;
        setState({ status: 'error', code, message, retry });
      },
      (status) => {
        if (!alive || status !== 'down') return;
        setState((previous) => previous.status === 'loading'
          ? { status: 'error', code: 'down', message: '', retry }
          : previous);
      },
      resolved.via,
    );
    return () => {
      alive = false;
      off();
    };
  }, [key, props.active, props.data, attempt]);

  return state;
}

/** 报价订阅结果。 */
export interface QuotesState {
  readonly status: 'idle' | 'loading' | 'ready' | 'unavailable' | 'error';
  readonly quotes: readonly CanvasQuote[];
  readonly message?: string;
  retry(): void;
}

function quoteOf(value: unknown): CanvasQuote | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  // 报价回包的对齐键是 `key`(旧 `ids` 订阅路径回显请求的 id)。
  const id = record['key'];
  const price = record['price'];
  if (typeof id !== 'string' || typeof price !== 'number') return undefined;
  return {
    instrumentId: id,
    ...(typeof record['code'] === 'string' ? { code: record['code'] } : {}),
    ...(typeof record['name'] === 'string' ? { name: record['name'] } : {}),
    price,
    pct: typeof record['pct'] === 'number' ? record['pct'] : 0,
    chg: typeof record['chg'] === 'number' ? record['chg'] : 0,
    ...(Array.isArray(record['spark'])
      ? { spark: record['spark'].filter((one): one is number => typeof one === 'number') }
      : {}),
  };
}

/**
 * 订阅一批标的的报价。
 * @param props - 卡片环境。
 * @param ids - 标的 id;空数组时不订阅。
 * @returns 报价状态。
 */
export function useQuotes(props: CanvasCardProps, ids: readonly string[]): QuotesState {
  const key = ids.join(',');
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<QuotesState>(
    ids.length === 0
      ? { status: 'idle', quotes: [], retry: () => undefined }
      : { status: 'loading', quotes: [], retry: () => undefined },
  );

  useEffect(() => {
    const retry = (): void => { setAttempt((value) => value + 1); };
    if (ids.length === 0) {
      setState({ status: 'idle', quotes: [], retry });
      return undefined;
    }
    if (!props.active) {
      setState({ status: 'loading', quotes: [], retry });
      return undefined;
    }
    const handle = props.data.quotes(ids, {
      onQuotes: (quotes) => {
        setState({ status: 'ready', quotes, retry });
      },
      onError: (code, message) => {
        setState({ status: 'error', quotes: [], message: message === '' ? code : message, retry });
      },
    });
    if (handle === undefined) {
      setState({ status: 'unavailable', quotes: [], retry });
      return undefined;
    }
    setState({ status: 'loading', quotes: [], retry });
    return () => { handle(); };
  }, [key, props.active, props.data, attempt]);

  return state;
}

/** 把订阅解析结果做成卡片请求的 key(页面里做去重)。 */
export function subscriptionKey(resolved: CanvasResolvedSubscription | undefined): string {
  return resolved === undefined ? '' : JSON.stringify([resolved.id, resolved.params ?? null]);
}
