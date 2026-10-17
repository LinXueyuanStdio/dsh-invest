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
