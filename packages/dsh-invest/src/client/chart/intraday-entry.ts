/**
 * 分时入口的宿主表：哪个 workspace host 支持分时、以及入口事件。
 *
 * 动作的 `when` 不能从 `ctx.symbol` 里恢复 venue（那是在解析 instrument 串），
 * 所以每个容器在自己的 subject/元数据变化时把结论写进这张表，`when` 只查表。
 *
 * @module dsh-invest/client/chart/intraday-entry
 */

import type { IntradaySubject } from '../../shared/invest/intraday.ts';
import type { VenueClock } from '../../shared/venue-clock.ts';

const SUPPORT = new WeakMap<HTMLElement, boolean>();
const CONTEXT = new WeakMap<HTMLElement, { readonly subject: IntradaySubject; readonly clock?: VenueClock }>();

/**
 * 写一个 host 的支持状态。
 * @param host - workspace 根元素。
 * @param supported - 有真实交易时段且支持 1m。
 */
export function setIntradaySupport(host: HTMLElement | undefined, supported: boolean): void {
  if (host !== undefined) SUPPORT.set(host, supported);
}

/**
 * 查一个 host 的支持状态。
 * @param host - 动作拿到的 `ctx.host`。
 * @returns 明确支持才 true；未知按 false（fail closed）。
 */
export function hostSupportsIntraday(host: Element | undefined): boolean {
  return host instanceof HTMLElement && SUPPORT.get(host) === true;
}

/** 写一个 host 的分时上下文（subject + venue clock），供动作取昨收。 */
export function setIntradayContext(
  host: HTMLElement | undefined,
  context: { readonly subject: IntradaySubject; readonly clock?: VenueClock } | undefined,
): void {
  if (host === undefined) return;
  if (context === undefined) CONTEXT.delete(host);
  else CONTEXT.set(host, context);
}

/** 读一个 host 的分时上下文；动作不解析 instrument 串。 */
export function intradayContextOf(host: Element | undefined): { readonly subject: IntradaySubject; readonly clock?: VenueClock } | undefined {
  return host instanceof HTMLElement ? CONTEXT.get(host) : undefined;
}

/** 打开分时的冒泡事件；派发在 `ctx.host` 上，只有源容器收到。 */
export const OPEN_INTRADAY_EVENT = 'dsh-invest:open-intraday';

/**
 * 从动作里请求进入分时。
 * @param host - `ctx.host`。
 */
export function requestIntraday(host: HTMLElement): void {
  host.dispatchEvent(new CustomEvent(OPEN_INTRADAY_EVENT, { bubbles: true }));
}
