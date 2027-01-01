import { worldCloses } from './host/world-closes.ts';
import { marketBindings, marketDatasets } from './host/market.ts';
import { env } from 'node:process';
import { adjustedCloses, corporateActions, extendedHours, marketInfo } from './host/chart-datasets.ts';
import { financeNews } from './host/rss.ts';
import { financials, trending } from './host/research.ts';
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
  if (typeof ctx.invest.provideDatasets === 'function') {
    const datasets = [globalQuotes, corporateActions, adjustedCloses, marketInfo, extendedHours, financials, trending, ...marketDatasets, worldCloses];
    // 官方 RSS 只允许私人非商业阅读，部署者选择启用后才进入目录。
    if (env.DSH_INVEST_YAHOO_PRIVATE_RSS === '1') datasets.push(financeNews);
    ctx.effect(() => ctx.invest.provideDatasets!(datasets), 'yahoo:datasets');
    if (ctx.invest.provideSceneBinding) {
      for (const binding of marketBindings) {
        ctx.effect(() => ctx.invest.provideSceneBinding!(binding), binding.scene);
      }
    }
  }
  ctx.effect(
    () => ctx.invest.provideVenues(yahooManifests().map((manifest) => ({ ...manifest, plugin: PLUGIN_NAME }))),
    'yahoo:venues',
  );
}
