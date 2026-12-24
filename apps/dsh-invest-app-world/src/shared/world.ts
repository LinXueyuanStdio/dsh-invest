/** 世界页的稳定 id：导航路径、页面栈 kind 与动作参数里的 lens 枚举共用。 */
export const WORLD_NAV_ID = 'world';
export const WORLD_NAV_ORDER = 15;
export const WORLD_PAGE_KIND = 'world:focus';
export const WORLD_ACTION_FOCUS = 'world.focus';
export const WORLD_ACTION_COMPARE = 'world.compare';

/** 预先声明，给客户端 / 宿主的类型测试一个稳定入口。 */
export const WORLD_ACTION_NAMES = [WORLD_ACTION_FOCUS, WORLD_ACTION_COMPARE] as const;
