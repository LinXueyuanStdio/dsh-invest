/**
 * 宿主半入口：把新浪财经的行情快照与期货 K 线注册进核心的微内核。
 *
 * 两个面：
 *  · `ctx.invest.provideDatasets` —— 全球 / 港股 / 美股 / 期货 / 黄金的快照。
 *    快照没有标的与周期轴，不进 venue。
 *  · `ctx.invest.provideVenues` —— `sina.futures` 一条 history-only venue，
 *    给期货与贵金属详情页画 K 线（行情页原来只能画报价）。
 *
 * @module dsh-invest-provider-sina
 */

import type { InvestHostCtx } from 'dsh-invest';
import { sinaDatasets } from './host/datasets.ts';
import { sinaManifests } from './shared/manifest.ts';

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
  // 旧核心没有 venue 注册面时只少期货 K 线，快照照常。
  if (typeof ctx.invest.provideVenues === 'function') {
    ctx.effect(() => ctx.invest.provideVenues(
      sinaManifests().map((manifest) => ({ ...manifest, plugin: name })),
    ), 'sina:venues');
  }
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
