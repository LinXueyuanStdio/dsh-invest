/**
 * 「把窗口切到某个会话」这一能力的持有者(`ctx.uiWorkspace.openSession`)。
 *
 * ## 为什么要绕一层
 *
 *  · 它是**可选**服务:精简外壳里没有 `uiWorkspace`,那时只能如实说「这个部署
 *    不能切」,而不是让整个插件 pending(见 AGENTS「服务注入的判据」);
 *  · 它**晚于**壳到达:cordis 的动态注入在服务出现时才回调,而壳在 `apply` 里
 *    就建好了。引擎持有者(`locale-source`)是同一种形状,这里沿用同一手法。
 *
 * 服务面跨版本会漂:这里只认「`openSession` 是函数」这一条,别的成员一概不碰。
 * @module dsh-invest/client/navigation
 */

/** 宿主 `uiWorkspace` 面里我们会用到的那一部分。 */
export interface UiWorkspaceFace {
  /** 选中一个会话并显示它的对话(宿主文档原话:one UI navigation action)。 */
  openSession?(target: string): void;
}

/** 当前可用的「切会话」函数;`undefined` = 这个部署没有这个能力。 */
let openSessionFn: ((sessionId: string) => void) | undefined;
const listeners = new Set<() => void>();

/** 通知订阅者能力面变了(壳与批准框都要跟着刷新可用性)。 */
function notify(): void {
  for (const listener of listeners) listener();
}

/**
 * 收下宿主给的能力面。
 *
 * 形状不符时**当作没有**:一个只会抛错的面比缺席更糟 —— 调用方得靠猜才知道
 * 「这个部署做不到」还是「这次调用炸了」。
 * @param face - `ctx.uiWorkspace`(形状不明);`undefined` = 服务走了。
 */
export function setUiWorkspace(face: UiWorkspaceFace | undefined): void {
  const openSession = face?.openSession;
  const next = typeof openSession === 'function'
    ? (sessionId: string): void => { openSession.call(face, sessionId); }
    : undefined;
  if (next === openSessionFn) return;
  openSessionFn = next;
  notify();
}

/** 当前的「切会话」函数;没有能力时 `undefined`。 */
export function getOpenSession(): ((sessionId: string) => void) | undefined {
  return openSessionFn;
}

/**
 * 订阅能力面的变化。
 * @param listener - 变化时调用。
 * @returns 退订函数。
 */
export function subscribeNavigation(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
