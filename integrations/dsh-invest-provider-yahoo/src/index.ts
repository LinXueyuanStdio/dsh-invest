import { globalQuotes } from './host/quotes.ts';
import type { InvestHostCtx } from 'dsh-invest';
import { PLUGIN_NAME } from './shared/descriptor.ts';
import { yahooManifests } from './shared/manifest.ts';

export const name = PLUGIN_NAME;

/** 静态 inject 只有注册面 `invest`；其它服务一律动态注入。 */
export const inject = ['invest'];

/**
 * 注册行情与目录。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  if (typeof ctx.invest.provideDatasets === 'function')
    ctx.effect(() => ctx.invest.provideDatasets!([globalQuotes]), 'yahoo:datasets');
  ctx.effect(
    () => ctx.invest.provideVenues(yahooManifests().map((manifest) => ({ ...manifest, plugin: PLUGIN_NAME }))),
    'yahoo:venues',
  );
}
