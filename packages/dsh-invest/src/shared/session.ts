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
 * 请求头名:页面所在工作区的绝对路径。
 *
 * 会话服务偶尔比 apply 晚到/不可用,只有 session id 时 Host 会退回 process.cwd
 * (桌面端是 home,不是当前工作区)。客户端把 `useSession` 拿到的 workspace 直接
 * 带过来,Host 才能在缺会话服务时仍然选中正确目录。
 */
export const WORKSPACE_HEADER = 'x-dsh-invest-workspace';

/**
 * 请求头名:页面当前语言。
 *
 * 宿主的问题/审批面板由 Host 侧发起,那里没有 `ctx.locale`(语言是客户端服务)。
 * 客户端在自己每一次请求上带一次语言,Host 记住最后一次,审批文案就能只出一种
 * 语言,而不是把中英双语塞给用户。
 */
export const LOCALE_HEADER = 'x-dsh-invest-locale';
