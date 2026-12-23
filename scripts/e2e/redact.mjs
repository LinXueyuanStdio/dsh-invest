/** e2e 的 stdout 会进 Actions 日志与 docs 分支；DSH 本地 web 的启动 token 不能留在那里。 */
const TOKEN_QUERY = /([?&]token=)[A-Za-z0-9_-]+/gu;

export function redactToken(text) {
  return text.replace(TOKEN_QUERY, '$1***');
}
