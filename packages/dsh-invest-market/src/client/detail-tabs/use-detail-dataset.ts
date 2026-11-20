/**
 * 详情 tab 的单条 dataset 订阅（symbol-keyed 的薄包装）。
 *
 * @module dsh-invest-market/client/detail-tabs/use-detail-dataset
 */

import type { InvestDataApi } from 'dsh-invest/client/service';
import type { DatasetCache } from '../dataset-cache.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';

/** 一条详情数据来源。 */
export interface DetailSource {
  /** `<plugin>:<local>`。 */
  readonly id: string;
  readonly params: Readonly<Record<string, unknown>>;
}

/**
 * 订阅一条详情 dataset。
 * @param data - 浏览器数据面。
 * @param cache - 详情缓存。
 * @param source - dataset id 与参数。
 * @returns 四态 + retry。
 */
export function useDetailDataset<T>(
  data: InvestDataApi,
  cache: DatasetCache,
  source: DetailSource,
): DatasetState<T> {
  return useDataset<T>(data, source.id, source.params, 0, cache);
}
