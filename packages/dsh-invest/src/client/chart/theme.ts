/**
 * 宿主明暗主题的读取 —— 纯 DOM 判断,不 import Vela。
 *
 * 单独成模块的原因:图表控制器与 Run 页的市值曲线都要读同一份主题,但后者不能
 * 顶层 import `vela-controller.ts`(那会把 ~2MB 的 Vela 带进不必打开图表的模块图)。
 *
 * @module dsh-invest/client/chart/theme
 */

/** Vela 的明暗主题名。 */
export type VelaThemeName = 'dark' | 'light';

/**
 * 读宿主的明暗主题。
 *
 * DSH 把深浅色写在 `document.body[data-ds-dark-theme]`(`ui-theme` 的启动代码),
 * 不是 `documentElement.dataset.theme`。后者只作旧部署兜底 —— 两者都读,是因为
 * 主题切换的观察者只盯 body,而首帧可能发生在 body 属性还没写上的时候。
 * @returns `'dark'` 或 `'light'`。
 */
export function readDocumentTheme(): VelaThemeName {
  if (typeof document === 'undefined') return 'light';
  /*
   * 宿主不同壳层把深色标志落在三处之一:body[data-ds-dark-theme](Web 默认)、
   * html[data-ds-dark-theme] 或 html/body[data-theme=dark],也有用 class 的旧壳。
   * 只认 body 那一个会让桌面端深色时不换主题 —— 图表变成一块白底。
   */
  const body = document.body;
  const root = document.documentElement;
  if (body.hasAttribute('data-ds-dark-theme') || root.hasAttribute('data-ds-dark-theme')) return 'dark';
  const theme = root.dataset['theme'] ?? body.dataset['theme'];
  if (theme === 'dark') return 'dark';
  if (root.classList.contains('dark') || body.classList.contains('dark')) return 'dark';
  return 'light';
}
