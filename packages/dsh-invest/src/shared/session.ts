/**
 * 会话标识的 wire 常量(双半共享)。
 *
 * 客户端把「这一页属于哪个会话」放进请求头,Host 据此选中该会话的工作区。
 * **它不是凭据**:只在本机路由上使用,值就是宿主自己的 session id,不携带权限。
 *
 * @module dsh-invest/shared/session
 */

/** 请求头名:页面所属的会话 id。 */
export const SESSION_HEADER = 'x-dsh-invest-session';

/**
 * 请求头名:页面当前语言。
 *
 * 宿主的问题/审批面板由 Host 侧发起,那里没有 `ctx.locale`(语言是客户端服务)。
 * 客户端在自己每一次请求上带一次语言,Host 记住最后一次,审批文案就能只出一种
 * 语言,而不是把中英双语塞给用户。
 */
export const LOCALE_HEADER = 'x-dsh-invest-locale';
