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
    locale: ctx.locale,
    mobile: ctx.variant === 'page',
    visible: ctx.visible,
    ...(ctx.colors.up === undefined ? {} : { upColor: ctx.colors.up }),
    ...(ctx.colors.down === undefined ? {} : { downColor: ctx.colors.down }),
    onPort: (port: DetailChartPort | undefined) => { ctx.attachChart(port); },
  });
}
