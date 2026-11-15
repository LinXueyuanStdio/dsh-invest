/** 本包的稳定名字与默认值(host/client 共用,避免各写一份)。 */
export const PLUGIN_NAME = 'dsh-invest-provider-viben';

/** 日志前缀。 */
export const LOG_PREFIX = '[dsh-invest-provider-viben]';

/**
 * 本插件的 HTTP 前缀。
 *
 * 与核心的 `/dsh-invest` 分开:插件可以独立卸载,路由也跟着消失。
 */
export const ROUTE_PREFIX = '/dsh-invest-viben';

/** 没有配置 `baseUrl` 时的默认值(线上 Viben 社区)。 */
export const DEFAULT_BASE_URL = 'https://viben.linxueyuan.online';

/** 一页动态的条数(上游上限 50)。 */
export const DEFAULT_PAGE_SIZE = 20;

/** 出站请求的超时(毫秒)。 */
export const REQUEST_TIMEOUT_MS = 8_000;

/** 登录请求体上限(邮箱 + 密码,远小于它)。 */
export const LOGIN_BODY_LIMIT = 16 * 1024;
