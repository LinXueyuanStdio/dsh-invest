/** 本包的命名空间常量(打断循环 import)。 */
export const NAMESPACE = 'dsh-invest-home';

/**
 * 首页在核心导航组里的页面 id。
 *
 * 它同时是 `ctx.invest.nav` 的注册 id 与壳的路径(`ui.ensure` / 恢复时用),
 * 所以必须稳定、可读;顺序上它是第一项(order 0),因为「首页」是默认落点。
 */
export const HOME_NAV_ID = 'home';

/**
 * tablist 席位的名字。
 *
 * 这是**本插件对外唯一的内容注入点**:下游插件用 `ctx.slots.inject` +
 * `slots.register({ name, id, order, label }, Component)` 注册一个 tab。首页自己
 * 不认任何具体 tab(关注/发现/推荐/热榜都在 provider 里)。
 *
 * 席位由本包声明(见 `client/slots.ts` 的 `HOME_SLOT_OWNER_ID`),声明方式是给
 * 宿主已渲染的 `shell.overlay` 挂一个空条目、把子席位写在它的 `children` 表里 ——
 * 宿主的席位核心要求「先声明后注册」,而首页的页面不是宿主画的席位。
 */
export const HOME_TABS_SLOT = 'dsh-invest-home.tabs';

/** 声明 tab 席位的那个空条目的 id(挂在 `shell.overlay` 里,什么都不画)。 */
export const HOME_SLOT_OWNER_ID = 'dsh-invest-home.slots';

/** 宿主唯一保证存在的全屏浮层席位;声明子席位的挂载点。 */
export const OVERLAY_SLOT = 'shell.overlay';
