/**
 * 宿主半入口:把 CCXT 的交易所注册进 dsh-invest 的微内核。
 *
 * 分两步,因为 `ccxt` 是**可选、动态加载**的依赖:
 *
 * 1. **curated 五个**(Coinbase / Hyperliquid / OKX / Bybit / Kraken)同步注册。它们
 *    各自有周期表、单页上限、ticker 映射或 WS 推送 —— 这些是手写过的协议知识。
 * 2. 其余交易所由 `discoverExchangeIds()` 在 `import('ccxt')` 成功后注册成长尾源。
 *    发现失败只告警:插件照常可用,只是没有长尾。
 *
 * 注册是**逐条隔离**的(见 `shared/register.ts`):一个 venue id 与别的插件撞车,
 * 只让那一条缺席,不会把同批其它源一起废掉。
 *
 * 除了行情,本包还给「标的详情」的盘口 tab 提供一个 `ccxt:depth` provider。它和
 * 数据源用同一份发现结果:curated 五个立即可用,长尾在发现完成后才 `accepts`。
 *
 * @module dsh-invest-provider-ccxt
 */

import type { ExecutorFactory, InvestHostCtx, LakeDriverFactory, SourceRegistrationLike } from 'dsh-invest';
import { ccxtDetailProvider } from './host/detail.ts';
import { discoverExchanges, resolvedMarketTypes, type CcxtExchangeInfo, type ExchangeListLoader } from './host/discovery.ts';
import { ccxtExecutorModes, createCcxtExchangeAdapter } from './host/exchange.ts';
import { ccxtExecutorMarkets, createCcxtExecutorFactory } from './host/executors.ts';
import { createCcxtBarSource } from './host/lake.ts';
import { ccxtVenue } from './host/venue.ts';
import { catalogSources, CURATED_IDS } from './shared/catalog.ts';
import { ccxtLongTailManifests, ccxtManifests } from './shared/manifest.ts';
import { PLUGIN_NAME, SOURCES, type CcxtSource } from './shared/descriptor.ts';
import {
  registerAll,
  registerDetails,
  registerExchanges,
  registerExecutors,
  registerLakeDrivers,
  type CtxLike,
} from './shared/register.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = PLUGIN_NAME;

/** curated 行情源走静态注册面；长尾/湖/执行器/详情仍动态注入。 */
export const inject = ['invest'];

/** 诊断里只放一行人类可读的消息。 */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function longTailSources(infos: readonly CcxtExchangeInfo[]): SourceRegistrationLike[] {
  return catalogSources(infos).map((source) => ({
    descriptor: {
      id: source.id,
      label: { zh: source.label, en: source.label },
      description: { zh: source.description, en: source.description },
      assetClass: 'crypto',
      order: source.order,
    },
    venue: ccxtVenue({
      id: source.id,
      market: source.market,
      ...(source.timeframes === undefined ? {} : { timeframes: source.timeframes }),
    }),
  }));
}

/**
 * 每个交易所一条湖驱动，服务它真实存在的全部 marketType。
 *
 * `has.fetchOHLCV === false` 或没有任何市场身份的交易所不注册 —— 挂了也取不到历史，
 * 没有市场类型则注册表本身就会拒绝。驱动与执行器共用同一份 `info.marketTypes`，
 * 所以两边的市场集合不会漂移。
 * @param infos - 发现到的能力清单。
 * @returns 湖驱动工厂。
 */
function lakeDrivers(infos: readonly CcxtExchangeInfo[]): LakeDriverFactory[] {
  return infos
    .filter((info) => info.hasFetchOHLCV && resolvedMarketTypes(info.marketTypes).length > 0)
    .map((info) => (http) => createCcxtBarSource({
      id: info.id,
      http,
      rateLimitMs: info.rateLimitMs,
      marketTypes: resolvedMarketTypes(info.marketTypes),
    }));
}

/**
 * 每个交易所 × **它真实存在的市场身份** × **它支持的模式** 一个执行器工厂。
 *
 * 不能无条件 `spot`/`perp` 各来一个:104 个 ccxt 交易所有只做现货的、有只做反向
 * 永续的,无条件生成的粗 id 会出现在 `/executors` 里被用户选中,直到下单才失败。
 * 市场身份取发现阶段的 {@link CcxtExchangeInfo.marketTypes},模式取 `has.sandbox`
 * (见 {@link ccxtExecutorModes});没有证据时保守地不注册,而不是猜一个。
 * @param infos - 发现到的能力清单。
 * @returns 执行器工厂。
 */
function executorFactories(infos: readonly CcxtExchangeInfo[]): ExecutorFactory[] {
  const factories: ExecutorFactory[] = [];
  for (const info of infos) {
    for (const marketType of resolvedMarketTypes(ccxtExecutorMarkets(info))) {
      for (const mode of ccxtExecutorModes(info)) {
        factories.push(createCcxtExecutorFactory(info, marketType, mode));
      }
    }
  }
  return factories;
}

/** `applyWith` 的可注入面(测试用)。 */
export interface CcxtApplyOptions {
  /** 交易所清单+能力加载器;缺省动态 import('ccxt')。 */
  readonly loadExchanges?: ExchangeListLoader;
  /** 诊断出口;缺省 `console.warn`。 */
  readonly warn?: (message: string) => void;
}

/**
 * 插件入口(宿主 loader 调用的那个)。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx & CtxLike): void {
  applyWith(ctx, {});
}

/**
 * 入口的可注入版本。
 *
 * 发现是异步的,而 `apply` 必须同步返回:curated 先注册,长尾在加载完成后补注册。
 * 卸载(dispose)之后到达的发现结果必须被丢弃,否则注册会活过一次插件生命周期。
 *
 * @param ctx - 宿主插件 context。
 * @param options - 注入面。
 */
export function applyWith(ctx: InvestHostCtx & CtxLike, options: CcxtApplyOptions = {}): void {
  const warn = options.warn ?? ((message: string) => console.warn(message));

  /**
   * 详情 provider 认的交易所集合。
   *
   * 它必须**先于**发现存在(详情注册是同步的),又要在发现回来后补上长尾 ——
   * 所以传的是一个活集合的快照函数,而不是一份拷贝。
   */
  const knownExchanges = new Set<string>(CURATED_IDS);

  // curated 五个走 manifest；长尾发现仍走旧的注册面（见 shared/manifest.ts 的说明）。
  ctx.effect(() => ctx.invest.provideVenues(ccxtManifests()), 'ccxt:curated');
  registerDetails(ctx, [ccxtDetailProvider({ exchanges: () => knownExchanges })]);

  /** 卸载后到达的发现结果不再注册。 */
  let disposed = false;
  if (typeof ctx.effect === 'function') {
    try {
      ctx.effect(() => () => { disposed = true; }, 'ccxt:discovery');
    } catch (error) {
      warn(`${PLUGIN_NAME} 卸载守卫注册失败(发现结果可能晚到):${describeError(error)}`);
    }
  }

  void discoverExchanges(options.loadExchanges)
    .then((infos) => {
      if (disposed) return;
      for (const info of infos) knownExchanges.add(info.id);
      // 全部市场身份都可表达的交易所走 manifest；其余整条留在旧注册面。
      const { manifests, legacy } = ccxtLongTailManifests(infos);
      for (const manifest of manifests) {
        // 逐条注册：某个长尾 id 与别的插件撞车时，只让那一条缺席。
        try {
          ctx.effect(() => ctx.invest.provideVenue(manifest), `ccxt:${manifest.id}`);
        } catch (error) {
          warn(`${PLUGIN_NAME} 长尾源 ${manifest.id} 未注册:${describeError(error)}`);
        }
      }
      const extras = longTailSources(legacy);
      if (extras.length > 0) registerAll(ctx, extras);
      // 已迁到 manifest lake 切面的长尾不再直接注册；curated 仍走旧表（它们没有 lake facet）。
      const migrated = new Set(manifests.map((manifest) => manifest.id));
      const lakeInfos = infos.filter((info) => !migrated.has(info.id));
      const drivers = lakeDrivers(lakeInfos);
      if (drivers.length > 0) registerLakeDrivers(ctx, drivers);
      /*
       * 空 `executorIds` 的适配器会被核心判成 `declares no executor` 并逐条告警。
       * 这种条目只可能来自连构造函数都拿不到的能力缺失；不注册它，而不是交给核心
       * 拒收。正常发现的交易所都有至少一个市场身份（见 discovery 的现货兜底）。
       */
      // 已有 execution facet 的长尾由 manifest 提供适配器与工厂，不再直注册。
      const executorMigrated = new Set(manifests.filter((manifest) => manifest.facets.execution !== undefined).map((manifest) => manifest.id));
      const adapters = infos
        .filter((info) => !executorMigrated.has(info.id))
        .map((info) => createCcxtExchangeAdapter(info))
        .filter((adapter) => adapter.executorIds.length > 0);
      if (adapters.length > 0) registerExchanges(ctx, adapters);
      const factories = executorFactories(infos.filter((info) => !executorMigrated.has(info.id)));
      if (factories.length > 0) registerExecutors(ctx, factories);
      console.info(
        `${PLUGIN_NAME}: 发现 ${infos.length} 个 ccxt 交易所,注册 ${extras.length} 个长尾源`
        + `、${drivers.length} 个湖驱动、${adapters.length} 个交易所适配器`
        + `、${factories.length} 个执行器工厂`,
      );
    })
    .catch((error: unknown) => {
      // 没有 ccxt / 版本太旧:curated 五个仍然注册了,取数时才会报「ccxt 未安装」。
      warn(`${PLUGIN_NAME} 交易所清单不可用,只保留 curated 源:${describeError(error)}`);
    });
}
