/**
 * `user-file`:用户自建的文件数据源(C 类数据源的第一种载体)。
 *
 * ## 它为什么值得做成一等公民
 *
 * 很多人的历史数据是**买来的离线包**,或者从别处导出的 CSV。要求他们先把数据
 * 灌进某个数据库,等于把"能用"推迟到"先搭一套管道"。所以文件源不是临时方案,
 * 它和公开端点源并列。
 *
 * ## 两个刻意的取舍
 *
 * 1. **一个 provider 实例 = 一个标的、一个频率。** 配置里带 `instrumentId`,
 *    请求别的标的时直接回 `not-covered`。描述符同时声明 `instruments`,
 *    于是**选源阶段**就会跳过它 —— 否则同一个文件会去回答任何标的的查询,
 *    而那是一条不报错的错误(数字看着都对,只是属于另一只票)。
 * 2. **每一次读取都重新读文件,不缓存。** 文件是用户随时会改的东西,而"改完
 *    界面没反应"是最难解释的一类问题。文件本身就小,读一次的代价远低于
 *    让用户怀疑自己的改动没生效。真正的缓存属于服务层(按 as-of 与 revision),
 *    不属于数据源。
 *
 * @module dsh-invest/host/providers/user-file
 */

import type { LocalizedText } from '../../shared/locale.ts';
import { dataFail, dataOk, type DataResult } from '../../shared/market/result.ts';
import type { AssetClass, InstrumentId } from '../../shared/market/ids.ts';
import type { DataField, ProviderDescriptor } from '../../shared/market/coverage.ts';
import type { Bar, SeriesRequest, SeriesResult } from '../../shared/market/series.ts';
import type { Resolution } from '../../shared/market/time.ts';
import { describeError } from '../../shared/errors.ts';
import { parseBarCsv } from './csv.ts';
import type { MarketDataProvider, ProviderPorts } from './types.ts';

/** 一份文件源的配置。 */
export interface UserFileProviderConfig {
  /** provider id。约定 `user:<名字>`,与 `ProviderConfig.id` 同一命名空间。 */
  readonly id: string;
  /** 展示名(双语)。 */
  readonly label: LocalizedText;
  /** 这份文件是哪个标的的序列。 */
  readonly instrumentId: InstrumentId;
  /** 它属于哪个市场。 */
  readonly venue: string;
  /** 品种类别。 */
  readonly assetClass: AssetClass;
  /** 文件里那根线是什么频率。 */
  readonly resolution: Resolution;
  /** 文件里有哪些列(归一化字段名)。 */
  readonly fields: readonly DataField[];
  /** 文件路径。核心侧会做路径围栏。 */
  readonly filePath: string;
}

/**
 * 按区间裁剪。`last` 优先于 `from`/`to` —— 请求里同时给出时语义是"最近 N 根",
 * 而不是"先按区间截再取尾巴"(后者在区间很窄时会得到少于 N 根,与用户预期不符)。
 * @param bars - 已按时间升序的 K 线。
 * @param range - 区间。
 * @returns 裁剪后的 K 线。
 */
function clip(bars: readonly Bar[], range: SeriesRequest['range']): readonly Bar[] {
  if (range.last !== undefined) return bars.slice(Math.max(0, bars.length - range.last));
  return bars.filter((bar) => (range.from === undefined || bar.eventTime >= range.from)
    && (range.to === undefined || bar.eventTime <= range.to));
}

/**
 * 造一个文件数据源。
 * @param config - 配置。
 * @param ports - 被允许的 IO。
 * @returns provider。
 */
export function createUserFileProvider(
  config: UserFileProviderConfig,
  ports: ProviderPorts,
): MarketDataProvider {
  const descriptor: ProviderDescriptor = {
    id: config.id,
    kind: 'user-file',
    label: config.label,
    capabilities: [{
      venue: config.venue,
      assetClass: config.assetClass,
      resolutions: [config.resolution],
      fields: config.fields,
    }],
    freshness: 'historical-only',
    credentials: 'none',
    instruments: [config.instrumentId],
  };

  return {
    descriptor,
    async series(request: SeriesRequest): Promise<DataResult<SeriesResult>> {
      const providerId = config.id;
      if (request.instrumentId !== config.instrumentId) {
        return dataFail(
          'not-covered',
          `${providerId} 只服务 ${config.instrumentId} 这一个标的`,
          { providerId },
        );
      }
      if (request.resolution !== config.resolution) {
        return dataFail(
          'not-covered',
          `${providerId} 只提供 ${config.resolution},这次要的是 ${request.resolution}`,
          { providerId },
        );
      }
      const missing = request.fields.filter((field) => !config.fields.includes(field));
      if (missing.length > 0) {
        return dataFail('not-covered', `${providerId} 不提供 ${missing.join(',')}`, { providerId });
      }

      let text: string;
      try {
        text = await ports.readTextFile(config.filePath);
      } catch (error) {
        // 读不到是**可重试**的:文件可能正在被写、路径可能刚建好、盘可能临时忙。
        return dataFail(
          'upstream-error',
          `读 ${config.filePath} 失败:${describeError(error)}`,
          { providerId },
        );
      }

      let bars: readonly Bar[];
      try {
        bars = parseBarCsv(text, request.fields);
      } catch (error) {
        // 文件坏了是**不可重试**的:得有人去改它。与上一条分开,正是为了让界面
        // 不要给出一个永远点不好的"重试"。
        return dataFail(
          'malformed-source',
          `${config.filePath} 解析失败:${describeError(error)}`,
          { providerId },
        );
      }

      return dataOk({
        instrumentId: request.instrumentId,
        resolution: request.resolution,
        asOf: request.asOf,
        // 文件源的代次恒为 1:它没有"被上游修订"这回事,变了就是用户改过文件,
        // 而那是"内容不同"而不是"同一份内容的另一代"。
        revision: 1,
        fetchedAt: ports.now(),
        stale: false,
        providerId,
        bars: clip(bars, request.range),
      });
    },
  };
}
