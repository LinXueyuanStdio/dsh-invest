/**
 * 宿主半入口：把新浪财经的全球行情快照注册进核心的微内核。
 *
 * 一个面：`ctx.invest.provideDatasets`。没有 venue —— 七个资产的快照没有标的与
 * 周期轴，塞进 venue 会把「一张表」写成「一条序列」。
 *
 * @module dsh-invest-provider-sina
 */

import type { InvestHostCtx } from 'dsh-invest';
import { sinaDatasets } from './host/datasets.ts';

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-provider-sina';

/** 注册面是静态依赖：缺 `invest` 就装不了。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideDatasets(
    sinaDatasets().map((provider) => ({ ...provider, plugin: name })),
  ), 'sina:datasets');
  // 自荐行情页/首页的全球快照场景；旧核心没有这个面时只少一个候选。
  if (typeof ctx.invest.provideSceneBinding === 'function') {
    ctx.effect(() => ctx.invest.provideSceneBinding!({
      scene: 'market:global',
      sceneVersion: 1,
      source: 'sina:global',
      plugin: name,
    }), 'sina:scene');
  }
}
