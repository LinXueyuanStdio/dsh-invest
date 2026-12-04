/**
 * 核心图表：详情 Vela 图 + 交给实例的 chart port。
 *
 * 插件注册更高 priority 的 chart 贡献即可整块替换；替换者应在 mount/unmount 时
 * 通过 `ctx.attachChart(port)` 交回自己的 port（`detail.chart.*` 动作依赖它）。
 *
 * @module dsh-invest/client/instrument/builtin/chart
 */

import { createElement, type ReactNode } from 'react';
import { InstrumentDetailChart } from '../../components/instrument-detail-chart.tsx';
import type { DetailChartPort, DetailContext } from '../types.ts';

/**
 * 默认图表。
 * @param ctx - 运行时上下文。
 * @returns 图表节点。
 */
export function CoreChart(ctx: DetailContext): ReactNode {
  return createElement(InstrumentDetailChart, {
    symbol: ctx.target.instrumentId,
    target: ctx.target,
    locale: ctx.locale,
    mobile: ctx.variant === 'page',
    visible: ctx.visible,
    ...(ctx.colors.up === undefined ? {} : { upColor: ctx.colors.up }),
    ...(ctx.colors.down === undefined ? {} : { downColor: ctx.colors.down }),
    onPort: (port: DetailChartPort | undefined) => { ctx.attachChart(port); },
    onSymbolChange: async (symbol: string) => {
      // ticker 允许不带 venue；保持当前 venue 才能让详情数据跟着图走。
      if (symbol.includes(':')) {
        ctx.openSymbol(symbol);
        return;
      }
      const at = ctx.target.instrumentId.indexOf(':');
      ctx.openSymbol(at > 0 ? `${ctx.target.instrumentId.slice(0, at)}:${symbol}` : symbol);
    },
  });
}
