/**
 * 工作台里**所有**外部链接的打开策略(偏好 `externalLinkOpening`)。
 *
 * ## 为什么是一个点击拦截器,而不是每个页面各调一次
 *
 * 有链接的地方分布在核心(资讯、公告、provider 文档、关于页)、子插件(首页快讯、
 * 行情资讯、研报)与第三方 provider 包(它们自己画卡片)里。逐处改成调一个函数意味着
 * 新加的链接默认**不遵守**这条偏好,而且子插件还得从核心手里拿到那个函数。
 *
 * 于是判据落在「这是不是本工作台画的东西」上:本仓库的样式约定要求我们的元素带
 * `dsh-invest-*` 类名(AGENTS「样式」),点击时顺着 anchor 往上找到这样一个祖先,
 * 就说明这一下点的是我们的链接。一处拦截,新页面不需要记得接。
 *
 * ## 为什么不改 `target` / `href`
 *
 * 修饰键点击(⌘/Ctrl/Shift/中键)刻意**不拦截**:那是用户明确要「在新窗口/系统
 * 浏览器里开」的手势,偏好只决定普通左键的去向。所以 anchor 上保留原本的
 * `href` + `target="_blank"` 作为兜底。
 *
 * @module dsh-invest/client/external-link
 */

import { DEFAULT_PREFS, type ExternalLinkOpening } from '../shared/prefs.ts';

/** 应用内打开所需要的那两条路(由 `apply` 注入;缺失时一律退回系统浏览器)。 */
export interface ExternalLinkTargets {
  /**
   * 把链接放进应用里。
   * @param url - 绝对 http(s) 地址。
   * @param title - 链接文字(页面栈的浏览器页拿它当标题)。
   * @returns 是否真的放下了;`false` 表示这个部署做不到,调用方退回系统浏览器。
   */
  inApp(url: string, title: string | undefined): boolean;
  /**
   * 系统浏览器的新标签页。省略 = 用 `window.open(…, '_blank')`(生产路径);
   * 测试注入它,就不必去替身 `window.open`。
   */
  external?(url: string): void;
}

/** 识别链接文字时的上限:页面标题会省略号截断,这里只防止一整段正文进 header。 */
const TITLE_LIMIT = 160;

let opening: ExternalLinkOpening = DEFAULT_PREFS.externalLinkOpening;

let targets: ExternalLinkTargets = { inApp: () => false };

/** 系统浏览器;没有 `window` 的环境(单元测试的纯逻辑)什么也不做。 */
function systemBrowser(url: string): void {
  if (typeof window === 'undefined') return;
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * 收下偏好值。
 *
 * 只认两个枚举值:过期/敌意的持久化值退回默认,而不是让「外部链接去了奇怪的地方」。
 * @param next - 偏好快照里的值。
 */
export function applyExternalLinkOpening(next: unknown): void {
  opening = next === 'in-app' ? 'in-app' : DEFAULT_PREFS.externalLinkOpening;
}

/** 当前打开方式。 */
export function currentExternalLinkOpening(): ExternalLinkOpening {
  return opening;
}

/**
 * 收下应用内打开的两条路。
 * @param next - 新的目标面;传 `undefined` 撤销(退回「只有系统浏览器」)。
 * @returns 恢复默认目标的函数。
 */
export function installExternalLinkTargets(next: ExternalLinkTargets | undefined): () => void {
  targets = next ?? { inApp: () => false };
  return () => {
    targets = { inApp: () => false };
  };
}

/** 本次调用该用哪个「开到系统浏览器」的函数。 */
function externalOpener(): (url: string) => void {
  return targets.external ?? systemBrowser;
}

/**
 * 把一个值收窄成绝对的 HTTP(S) 地址。
 *
 * 只放行 `http://` / `https://`:`mailto:`、`file:`、`dsh-resource://` 与相对路径
 * 各有自己的去处,不该被「外部链接」这条偏好改道。
 * @param value - `href` 或任意字符串。
 * @returns 去掉首尾空白的地址;不是 http(s) 时 undefined。
 */
export function httpUrlOf(value: string | null | undefined): string | undefined {
  const href = (value ?? '').trim();
  return /^https?:\/\/[^\s]+$/i.test(href) ? href : undefined;
}

/**
 * 无论偏好与目标面是什么,都在系统浏览器里打开。
 *
 * 应用内浏览器页的「在浏览器打开」用它:那条动作的语义就是「换个地方」,
 * 再按偏好走一次会把它压成第二页。
 * @param url - 绝对 http(s) 地址(非 http(s) 直接忽略)。
 */
export function openInSystemBrowser(url: string): void {
  const href = httpUrlOf(url);
  if (href !== undefined) systemBrowser(href);
}

/**
 * 按当前偏好打开一个外部链接。
 *
 * 应用内打开失败(右栏没有浏览器 tab 类型、没有在屏会话、页面栈没挂)时**退回**
 * 系统浏览器 —— 点了没反应是这里最坏的失败。
 * @param url - 绝对 http(s) 地址(非 http(s) 直接忽略)。
 * @param title - 链接文字,浏览器页拿它当标题。
 */
export function openExternalLink(url: string, title?: string): void {
  const href = httpUrlOf(url);
  if (href === undefined) return;
  if (opening === 'in-app' && targets.inApp(href, title) === true) return;
  externalOpener()(href);
}

/** 点击拦截器的入参。 */
export interface ExternalLinkClickOptions {
  /** 挂监听的那份文档(测试可传替身)。 */
  readonly document?: Document;
  /** 这个 anchor 是不是本工作台渲染的。缺省按 `dsh-invest-*` 类名判。 */
  readonly owns?: (anchor: Element) => boolean;
  /** 本应用的 origin;同源链接原样放行(界面内部导航)。缺省 `window.location.origin`。 */
  readonly selfOrigin?: string;
}

/** `href` 解析成绝对地址;相对地址按文档 base 解析。 */
function absoluteHrefOf(anchor: Element, base: string | undefined): string | undefined {
  const raw = anchor.getAttribute('href');
  if (raw === null) return undefined;
  if (base === undefined) return raw.trim() === '' ? undefined : raw.trim();
  try {
    return new URL(raw, base).href;
  } catch {
    return undefined;
  }
}

/**
 * 同一个 origin 的链接属于**界面内部导航**（设置页、应用自己的路由），不是「外部
 * 链接」：把它改道进浏览器页/系统浏览器会把用户从应用里带丢。
 * @param url - 已解析成绝对地址的 `href`。
 * @param selfOrigin - 本应用的 origin。
 * @returns 是否同源。
 */
export function isSameOriginUrl(url: string, selfOrigin: string | undefined): boolean {
  if (selfOrigin === undefined || selfOrigin === '' || selfOrigin === 'null') return false;
  try {
    return new URL(url).origin === new URL(selfOrigin).origin;
  } catch {
    return false;
  }
}

/**
 * 本工作台的链接判据:anchor 自己或任一祖先把 `dsh-invest-*` 写在 class 里。
 *
 * 弹窗类内容 portal 到 `document.body`(不落在工作台根节点里面),所以判据必须
 * 看祖先类名而不是某个固定的根元素。
 * @param anchor - 被点的链接。
 * @returns 是否是我们的链接。
 */
export function isWorkbenchLink(anchor: Element): boolean {
  return anchor.closest('[class*="dsh-invest-"]') !== null;
}

/** 链接文字 → 页面标题;空白时 undefined,过长时截断。 */
function titleOf(anchor: Element): string | undefined {
  const text = (anchor.getAttribute('title') ?? anchor.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text === '' ? undefined : text.slice(0, TITLE_LIMIT);
}

/**
 * 在文档上装一次点击拦截。
 *
 * 捕获阶段、`document` 级:`preventDefault` 必须在浏览器开始导航之前发生,且不能
 * 被页面自己的冒泡处理抢先。
 * @param options - 见 {@link ExternalLinkClickOptions}。
 * @returns 摘掉监听的函数。
 */
export function installExternalLinkClicks(options: ExternalLinkClickOptions = {}): () => void {
  const doc = options.document ?? (typeof document === 'undefined' ? undefined : document);
  /*
   * 特征探测而不是假定:verify 的替身宿主与某些精简外壳里,`document` 只是一份
   * 够画席位的壳(没有事件面)。那时拦不了点击,但插件照常加载。
   */
  if (doc === undefined || typeof doc.addEventListener !== 'function') {
    return () => { /* 没有事件面就没有可拦的 */ };
  }
  const owns = options.owns ?? isWorkbenchLink;
  const selfOrigin = options.selfOrigin
    ?? (typeof window === 'undefined' ? undefined : window.location.origin);
  // 替身文档（verify/单测）可能没有 baseURI：没有就按原样比，不猜。
  const base = typeof doc.baseURI === 'string' ? doc.baseURI : undefined;
  const onClick = (event: MouseEvent): void => {
    // 修饰键/中键是用户明确要求「系统浏览器」的手势,不抢。
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target;
    if (typeof (target as Element | null)?.closest !== 'function') return;
    const anchor = (target as Element).closest('a[href]');
    if (anchor === null || !owns(anchor)) return;
    const url = httpUrlOf(absoluteHrefOf(anchor, base));
    if (url === undefined) return;
    // 同源 = 界面内部导航:既不是「外部链接」,也不该被这条偏好改道。
    if (isSameOriginUrl(url, selfOrigin)) return;
    event.preventDefault();
    openExternalLink(url, titleOf(anchor));
  };
  doc.addEventListener('click', onClick, true);
  return () => { doc.removeEventListener('click', onClick, true); };
}
