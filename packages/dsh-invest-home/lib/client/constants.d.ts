/** 本包的命名空间常量(打断循环 import)。 */
export declare const NAMESPACE = "dsh-invest-home";
/**
 * 首页在核心导航组里的页面 id。
 *
 * 它同时是 `ctx.invest.nav` 的注册 id 与壳的路径(`ui.ensure` / 恢复时用),
 * 所以必须稳定、可读;顺序上它是第一项(order 0),因为「首页」是默认落点。
 */
export declare const HOME_NAV_ID = "home";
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
export declare const HOME_TABS_SLOT = "dsh-invest-home.tabs";
/**
 * 发现 tab 内容区的席位名(single slot)。
 *
 * 默认卡片容器**还没有注册**(浏览器半入口之后补上):它将走同一条公开注册路径,
 * 以兜底优先级(1000)注册;下游插件用更低的 priority 整页替换,卸载后自动回落。
 */
export declare const HOME_DISCOVER_SLOT = "dsh-invest-home.discover";
/** 单卡组件的席位名(list):插件按 `<plugin>:<local>` 注册卡片组件,默认容器按 id 取。 */
export declare const HOME_CARDS_SLOT = "dsh-invest-home.cards";
/** 卡片详情的席位名(list):与卡片成对注册,详情按同一个 id 找组件。 */
export declare const HOME_CARD_DETAILS_SLOT = "dsh-invest-home.card-details";
/** 声明 tab 席位的那个空条目的 id(挂在 `shell.overlay` 里,什么都不画)。 */
export declare const HOME_SLOT_OWNER_ID = "dsh-invest-home.slots";
/** 宿主唯一保证存在的全屏浮层席位;声明子席位的挂载点。 */
export declare const OVERLAY_SLOT = "shell.overlay";
