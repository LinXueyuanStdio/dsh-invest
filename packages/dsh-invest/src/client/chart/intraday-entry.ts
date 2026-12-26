/** 分时入口按 workspace 投影，返回位置按图表实例隔离。 */
import type { WidgetContext } from '@luxalgo/vela/plugin';
import type { IntradayPrevious } from '../../shared/document.ts';
import { isIntradayPriceStyle } from '../../shared/invest/intraday.ts';

const SUPPORT = new WeakMap<HTMLElement, boolean>();
const PREVIOUS = new WeakMap<WidgetContext['chart'], IntradayPrevious>();

export function setIntradaySupport(host: HTMLElement | undefined, supported: boolean): void {
  if (host !== undefined) SUPPORT.set(host, supported);
}

export function hostSupportsIntraday(host: Element | undefined): boolean {
  return host instanceof HTMLElement && SUPPORT.get(host) === true;
}

/** 只在普通画法进入分时时记录，单日与五日互切共用同一个返回位置。 */
export function rememberIntradayPrevious(chart: WidgetContext['chart'], previous: IntradayPrevious): void {
  if (typeof previous?.priceStyle !== 'string' || previous.priceStyle === '' || isIntradayPriceStyle(previous.priceStyle)) return;
  if (typeof previous.timeframe !== 'string' || previous.timeframe === '') return;
  PREVIOUS.set(chart, previous);
}

export function intradayPreviousOf(chart: WidgetContext['chart']): IntradayPrevious | undefined {
  return PREVIOUS.get(chart);
}

export function exitIntraday(ctx: WidgetContext): void {
  const previous = PREVIOUS.get(ctx.chart);
  ctx.setPriceStyle(previous?.priceStyle ?? 'candles');
  if (previous !== undefined) ctx.setTimeframe(previous.timeframe);
}
