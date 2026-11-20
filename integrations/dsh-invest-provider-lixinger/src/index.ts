/**
 * host 半入口：把理杏仁的指数跟踪基金注册成 dataset，并挂一张 Token 配置卡片。
 *
 * 没有 venue、没有路由、没有客户端半：核心不认识理杏仁，指数详情页的「相关 ETF」
 * tab 在 dsh-invest-market 里按 dataset id 订阅。注册失败只让这个源缺席，不阻断
 * 宿主启动（结构错误记一条可检索日志）。
 *
 * @module dsh-invest-provider-lixinger
 */

import type { InvestHostCtx, InvestLogger } from 'dsh-invest';
import { lixingerDatasetProviders } from './host/datasets.ts';
import { registerProviderConfig } from './host/provider-config.ts';

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-provider-lixinger';

/** 静态 inject：`invest` 是唯一必需的注册面。 */
export const inject = ['invest'];

/** 取宿主 logger；没有就退回 console（子插件不 value-import 核心 logger）。 */
function warnOf(ctx: InvestHostCtx): (message: string) => void {
  const holder = ctx as unknown as {
    logger?: (ns: string) => Partial<InvestLogger> & { warn?: (m: string) => void };
  };
  const logger = holder.logger?.(name);
  const warn = logger?.warn;
  return (message) => {
    if (typeof warn === 'function') warn.call(logger, message);
    else console.warn(`[${name}] ${message}`);
  };
}

/**
 * 插件入口。
 * @param ctx - 宿主上下文。
 */
export function apply(ctx: InvestHostCtx): void {
  const warn = warnOf(ctx);
  ctx.effect(() => {
    try {
      return ctx.invest.provideDatasets(lixingerDatasetProviders({
        credentials: () => ctx.invest.credentials,
      }));
    } catch (error) {
      warn(`注册理杏仁 dataset 失败，源将缺席：${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }, 'dsh-invest-provider-lixinger:datasets');
  registerProviderConfig(ctx, warn);
}
