/**
 * 动作辅助的公共入口。
 *
 * MCP / CLI 等仓库内工具需要与宿主相同的动作详情投影、结果脱敏与分页；它们通过
 * `dsh-invest/actions` 使用这一小份代码，不再跨包相对引用核心源码，也不把整个
 * host 注册面拉进外部产物。
 *
 * @module dsh-invest/actions
 */

export { actionDetailOf, type ActionCatalogEntry } from './host/actions/args.ts';
export {
  MAX_RESULT_CHARS,
  READ_RESULT_ARGS,
  canPage,
  redactResult,
  ResultPages,
} from './host/actions/result-pages.ts';
