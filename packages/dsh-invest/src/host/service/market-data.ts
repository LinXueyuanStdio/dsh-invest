/**
 * 服务层:选源 → 缓存 → 调用 → 校验回声 → 回填。
 *
 * 这是「全覆盖判定式」真正被执行的地方,也是全篇最容易出隐蔽错误的一层。
 * 四条不变量,每条都对应一类真实故障:
 *
 * 1. **失败是返回值,不是异常。** provider 抛出的任何东西(包括**同步**抛出)都要被
 *    折成 `upstream-error` 的 `DataResult`。一个写坏的 provider 不该把服务打穿 ——
 *    那会让"某一只票取不到数"变成"整个工作台白屏"。
 * 2. **失败不进缓存。** 缓存失败等于把一次临时故障固化成一小时的错误,
 *    而用户点"重试"时打不到上游 —— 表现是"重试按钮是假的"。
 * 3. **缓存键必须含 `asOf` 与区间。** 不含 `asOf` 会让一次回测读到另一代数据
 *    (最隐蔽的一类错误:只在数据被修订后才显形);不含区间会让"最近 5 根"与
 *    "最近 250 根"互相覆盖。
 * 4. **上游的结果必须"回声"正确。** 标的或频率对不上就是 provider 实现有误,
 *    而那类错误不报错、只是数字属于另一只票 —— 必须在这里拦下,并且**不缓存**。
 *
 * @module dsh-invest/host/service/market-data
 */

import { describeError } from '../../shared/errors.ts';
import { dataFail, dataOk, requestKey, type DataResult } from '../../shared/market/result.ts';
import type { DataNeed, InstrumentScope } from '../../shared/market/coverage.ts';
import type { RangeSpec, SeriesRequest, SeriesResult } from '../../shared/market/series.ts';
import { createProviderRegistry, type ProviderRegistry } from '../providers/registry.ts';
import type { MarketDataProvider } from '../providers/types.ts';

/*
 * `InstrumentScope` 定义在契约层(`shared/market/coverage.ts`)而不是这里:
 * 两半都要用它 —— host 半拿它选源,client 半拿它构造 `DataRequest`。
 * 这里再导出一次只是为了不改变本模块原有的公开面。
 */
export type { InstrumentScope };

/** 服务构造参数。 */
export interface MarketDataServiceOptions {
  /** 诊断出口。 */
  readonly warn: (message: string) => void;
  /** 缓存条目上限,默认 64。 */
  readonly cacheLimit?: number;
}

/** 行情服务。 */
export interface MarketDataService {
  /** 源注册表(装配期往里注册)。 */
  readonly providers: ProviderRegistry;
  /**
   * 读一段时序。
   * @param request - 请求(`asOf` 必填)。
   * @param scope - 标的市场属性。
   * @returns 数据或一条带原因的失败说明。
   */
  series(request: SeriesRequest, scope: InstrumentScope): Promise<DataResult<SeriesResult>>;
  /** 当前缓存条目数(诊断/测试用)。 */
  cacheSize(): number;
  /** 清空缓存。 */
  clearCache(): void;
}

/**
 * 区间的键形式。
 *
 * 缺省值用空串而不是 `undefined`:后者在 `join` 里会变成字面量 `"undefined"`,
 * 于是"没有 from"与"from 恰好是字符串 undefined"无法区分。
 * @param range - 区间。
 * @returns 稳定字符串。
 */
function rangeKey(range: RangeSpec): string {
  return [range.from ?? '', range.to ?? '', range.last ?? ''].join(':');
}

/**
 * 造一个行情服务。
 * @param options - 构造参数。
 * @returns 服务。
 */
export function createMarketDataService(options: MarketDataServiceOptions): MarketDataService {
  const providers = createProviderRegistry(options.warn);
  const limit = options.cacheLimit ?? 64;
  const cache = new Map<string, SeriesResult>();
  const inFlight = new Map<string, Promise<DataResult<SeriesResult>>>();

  /** 记进缓存,超上限就丢最早插入的那条(`Map` 的迭代序即插入序)。 */
  const remember = (key: string, value: SeriesResult): void => {
    cache.set(key, value);
    if (cache.size <= limit) return;
    const oldest = cache.keys().next();
    if (oldest.done !== true) cache.delete(oldest.value);
  };

  /** 上游结果必须是我们要的那一份。 */
  const echoProblem = (request: SeriesRequest, value: SeriesResult): string | null => {
    if (value.instrumentId !== request.instrumentId) return `返回的标的是 ${value.instrumentId}`;
    if (value.resolution !== request.resolution) return `返回的频率是 ${value.resolution}`;
    return null;
  };

  /** 真正打一次上游。**永不 reject** —— 失败也要变成返回值。 */
  const work = async (
    provider: MarketDataProvider,
    request: SeriesRequest,
    key: string,
  ): Promise<DataResult<SeriesResult>> => {
    try {
      const result = await provider.series(request);
      if (!result.ok) return result;
      const problem = echoProblem(request, result.value);
      if (problem !== null) {
        return dataFail(
          'upstream-error',
          `${provider.descriptor.id} ${problem}(provider 实现有误)`,
          { providerId: provider.descriptor.id },
        );
      }
      remember(key, result.value);
      return result;
    } catch (error) {
      return dataFail(
        'upstream-error',
        `${provider.descriptor.id} 抛出了异常:${describeError(error)}`,
        { providerId: provider.descriptor.id },
      );
    }
  };

  /**
   * 登记在飞请求。
   *
   * 用 `.then` 而不是 `.finally` 清理:`then` 的回调**总是在微任务里**跑,
   * 所以即使 `work` 一上来就同步落定(provider 同步抛错),清理也发生在
   * `inFlight.set` **之后**。否则会留下一条永不消失的在飞记录,后续同样的请求
   * 会永远拿到那个旧结果 —— 单飞实现最经典的一个坑。
   */
  const track = (
    key: string,
    started: Promise<DataResult<SeriesResult>>,
  ): Promise<DataResult<SeriesResult>> => {
    inFlight.set(key, started);
    const settle = (): void => { inFlight.delete(key); };
    void started.then(settle, settle);
    return started;
  };

  const series = async (
    request: SeriesRequest,
    scope: InstrumentScope,
  ): Promise<DataResult<SeriesResult>> => {
    const need: DataNeed = {
      instrumentId: request.instrumentId,
      venue: scope.venue,
      assetClass: scope.assetClass,
      resolution: request.resolution,
      fields: request.fields,
    };
    const plan = providers.select(need);
    if (plan.kind === 'missing') return { ok: false, error: plan.error };

    const key = [
      scope.venue,
      requestKey({
        instrumentId: request.instrumentId,
        resolution: request.resolution,
        asOf: request.asOf,
        fields: request.fields,
      }),
      rangeKey(request.range),
    ].join('|');

    const hit = cache.get(key);
    // 命中缓存要**说出来**:界面据此显示"这份是缓存",而不是把旧数据当实时。
    if (hit !== undefined) return dataOk({ ...hit, stale: true });

    const pending = inFlight.get(key);
    if (pending !== undefined) return pending;

    return track(key, work(plan.provider, request, key));
  };

  return {
    providers,
    series,
    cacheSize: () => cache.size,
    clearCache: () => { cache.clear(); },
  };
}
