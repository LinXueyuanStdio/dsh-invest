/**
 * 宿主半入口:把 CoinDesk 的通用加密资讯注册进核心的微内核。
 *
 * 本包只有一面:`investDetails`(详情面板的 `news` tab)。它不注册行情 venue、
 * 不注册湖驱动、也不需要浏览器半 —— CoinDesk 只提供新闻。
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 * 缺了这个包,加密标的的资讯会由 Binance 公告 / The Block 提供;装上它之后,
 * 命中 CoinDesk 标题的币种会先显示 CoinDesk 的新闻。
 *
 * @module dsh-invest-provider-coindesk
 */

import type { InvestHostCtx } from 'dsh-invest';
import { coindeskDetailProvider } from './host/detail.ts';
import { PLUGIN_NAME } from './shared/descriptor.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = PLUGIN_NAME;

/** 只依赖投资注册面。 */
export const inject = ['invest'];

/**
 * 插件入口。
 *
 * 详情 provider 动态注入、缺席只告警:宿主没有 `investDetails` 时插件仍然装得
 * 上,只是不贡献资讯。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  const provider = coindeskDetailProvider();
  ctx.effect(() => ctx.invest.provideDetail(provider), 'coindesk:detail');
}
