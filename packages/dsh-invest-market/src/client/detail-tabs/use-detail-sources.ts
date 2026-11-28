/**
 * 多来源顺序回退：只订阅当前候选；失败/限速前进，空态是合法终态。
 *
 * 回退必须发生在**同一个标的**上（调用方保证所有 source 的 params 来自同一个
 * index/ticker）；这里不负责跨标的合并。
 *
 * @module dsh-invest-market/client/detail-tabs/use-detail-sources
 */

import { useCallback, useEffect, useState } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { DatasetCache } from '../dataset-cache.ts';
import { canonicalCacheParams } from '../../shared/dataset-cache.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import type { DetailSource } from './use-detail-dataset.ts';

/** 回退后的状态：多一个当前来源 id 与统一重试。 */
export type DetailSourcesState<T> = DatasetState<T> & {
  /** 当前正在显示（或最后尝试）的来源。 */
  readonly sourceId: string;
  /** 回到第一个来源重新开始。 */
  readonly retry: () => void;
};

/** 单条来源的身份键（id + 规范化参数）。 */
function sourceKey(source: DetailSource): string {
  return `${source.id}\u0000${canonicalCacheParams(source.params)}`;
}

/**
 * 按顺序回退地订阅一组来源。
 * @param data - 浏览器数据面。
 * @param cache - 详情缓存。
 * @param sources - 非空、按优先级排列；同一标的的不同来源。
 * @returns 当前来源的状态 + sourceId + retry。
 */
export function useDetailSources<T>(
  data: InvestDataApi,
  cache: DatasetCache,
  sources: readonly [DetailSource, ...DetailSource[]],
): DetailSourcesState<T> {
  const keys = sources.map(sourceKey).join('|');
  const [cursor, setCursor] = useState(0);
  const active = sources[Math.min(cursor, sources.length - 1)]!;
  const state = useDataset<T>(data, active.id, active.params, cursor, cache, {
    ...(active.scene === true ? { scene: true } : {}),
  });
  const errorCode = state.status === 'error' ? state.code : '';

  // 来源列表变化（换标的/换来源集合）时回到第一个；第一次挂载也会跑一次，幂等。
  useEffect(() => {
    setCursor(0);
  }, [keys]);

  useEffect(() => {
    if (state.status !== 'error') return;
    if (cursor >= sources.length - 1) return;
    setCursor((one) => Math.min(one + 1, sources.length - 1));
  }, [state.status, errorCode, cursor, sources.length]);

  const retry = useCallback(() => {
    if (cursor === 0) {
      state.retry();
      return;
    }
    setCursor(0);
  }, [cursor, state.retry]);

  return { ...state, sourceId: active.id, retry };
}
