/**
 * 详情 tab 的单条 场景 订阅（symbol-keyed 的薄包装）。
 *
 * @module dsh-invest-market/client/detail-tabs/use-detail-dataset
 */

import type { InvestDataApi } from 'dsh-invest/client/service';
import { useDataset, type DatasetState } from '../use-dataset.ts';

/** 一条详情数据来源。 */
export interface DetailSource {
  /** 场景 id。 */
  readonly id: string;
  readonly params: Readonly<Record<string, unknown>>;
}

/**
 * 订阅一条详情 场景。
 * @param data - 浏览器数据面。
 * @param source - 场景 id 与参数。
 * @returns 四态 + retry。
 */
export function useDetailDataset<T>(
  data: InvestDataApi,
  source: DetailSource,
): DatasetState<T> {
  return useDataset<T>(data, source.id, source.params);
}
