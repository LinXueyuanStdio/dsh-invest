/**
 * 分时入口的宿主表：哪个 workspace host 支持分时、以及入口事件。
 *
 * 动作的 `when` 不能从 `ctx.symbol` 里恢复 venue（那是在解析 instrument 串），
 * 所以每个容器在自己的 subject/元数据变化时把结论写进这张表，`when` 只查表。
 *
 * @module dsh-invest/client/chart/intraday-entry
 */

const SUPPORT = new WeakMap<HTMLElement, boolean>();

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

/** 打开分时的冒泡事件；派发在 `ctx.host` 上，只有源容器收到。 */
export const OPEN_INTRADAY_EVENT = 'dsh-invest:open-intraday';

/**
 * 从动作里请求进入分时。
 * @param host - `ctx.host`。
 */
export function requestIntraday(host: HTMLElement): void {
  host.dispatchEvent(new CustomEvent(OPEN_INTRADAY_EVENT, { bubbles: true }));
}
