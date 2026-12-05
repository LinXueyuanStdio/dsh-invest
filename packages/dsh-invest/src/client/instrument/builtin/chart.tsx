/**
 * 核心图表：详情 Vela 图 + 交给实例的 chart port。
 *
 * 插件注册更高 priority 的 chart 贡献即可整块替换；替换者应在 mount/unmount 时
 * 通过 `ctx.attachChart(port)` 交回自己的 port（`detail.chart.*` 动作依赖它）。
 *
 * @module dsh-invest/client/instrument/builtin/chart
 */

import { createElement, type ReactNode } from 'react';
import { parseInstrumentRef, symbolOfInstrument } from '../../../shared/invest/identity.ts';
import { InstrumentDetailChart } from '../../components/instrument-detail-chart.tsx';
import type { DetailChartPort, DetailContext, DetailTarget, InstrumentDetailTarget } from '../types.ts';

/**
 * 图里换了 ticker 后，详情该打开的标的。
 *
 * 图给的 ticker 可能不带 venue；保持当前 venue/市场，避免又按第一个冒号拆一次
 * `instrumentId`。交回的是结构化目标：`openSymbol` 与详情实例都不必再拆串。
 * @param target - 当前详情目标。
 * @param symbol - 图交回的 ticker 或完整标的串。
 * @returns 下一个结构化目标。
 */
export function nextSymbolFor(target: InstrumentDetailTarget, symbol: string): DetailTarget {
  const ref = parseInstrumentRef(symbol);
  if (ref !== undefined) {
    return {
      instrumentId: symbol,
      venue: ref.venue,
      ticker: ref.ticker,
      ...(ref.market === undefined ? {} : { market: ref.market }),
    };
  }
  const venue = target.venue ?? parseInstrumentRef(target.instrumentId)?.venue ?? '';
  if (venue === '') return { instrumentId: symbol, ticker: symbol };
  return {
    instrumentId: symbolOfInstrument({
      venue,
      ticker: symbol,
      ...(target.market === undefined ? {} : { market: target.market }),
    }),
    venue,
    ticker: symbol,
    ...(target.market === undefined ? {} : { market: target.market }),
  };
}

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
      ctx.openSymbol(nextSymbolFor(ctx.target, symbol));
    },
  });
}
