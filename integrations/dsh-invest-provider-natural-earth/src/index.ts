/**
 * 宿主入口：把 Natural Earth 的简化国界注册为一个只读 dataset。
 *
 * 这个包没有浏览器半；界面由 `dsh-invest-app-world` 消费，任何按国家着色的视图都
 * 可以复用同一条 `natural-earth:countries`。
 */
import type { InvestHostCtx } from 'dsh-invest';
import { naturalEarthCountriesDataset } from './host/dataset.ts';

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-provider-natural-earth';

/** 注册面是静态依赖：缺 `invest` 就装不了。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideDatasets(
    [{ ...naturalEarthCountriesDataset, plugin: name }],
  ), 'natural-earth:datasets');
}
