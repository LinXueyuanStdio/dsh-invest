import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ActionResult, InvestActionInfo } from 'dsh-invest';
import { effectiveActionTimeout, HostError } from 'dsh-invest-host-client';
import { actionDetailOf } from '../../../packages/dsh-invest/src/host/actions/args.ts';
import { redactResult, ResultPages } from '../../../packages/dsh-invest/src/host/actions/result-pages.ts';
import { version } from '../package.json';
import { openHost, type Options } from './host.ts';

const description = [
  '调用本机 DSH 投资工作台。先用 name="list_actions" 获取可用动作，args.query 可按名称或标题进行子串搜索。',
  '用 name="view_action", args={"actionName":"data.search"} 查看参数和示例，再用动作名和对应 args 调用。',
  '大结果按 json-parts 分页，照抄 result.next 的 name 和 args 续读，直到 next 为 null。',
  '写入前请征得用户确认。超时或中断后先核实状态，切勿重复提交。',
].join('\n');

function permitted(action: InvestActionInfo, allow: ReadonlySet<string>): boolean {
  // pure 只描述重试语义。账户、脚本执行等即使标为 pure 也需要显式授权。
  if (action.side !== 'host' || action.class === 'render' || action.name === 'executor.api_key.create') return false;
  if (allow.has(action.name)) return true;
  return action.idempotency === 'pure' && (action.name.startsWith('data.') || action.name === 'settings.list_sources');
}

function reply(value: Record<string, unknown>, isError = false): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value, isError };
}

function failure(code: string, message: string, retryable = false): CallToolResult {
  return reply({ ok: false, code, message, retryable }, true);
}

function rejected(value: ActionResult): boolean {
  return !value.ok || (typeof value.result === 'object' && value.result !== null
    && 'ok' in value.result && value.result.ok === false);
}

const INLINE_CHARS = 16_000;
const listArgs = z.strictObject({ query: z.string().optional() });
const viewArgs = z.strictObject({ actionName: z.string().min(1) });

export function createServer(options: Options): McpServer {
  const server = new McpServer({ name: 'dsh-invest-mcp', version });
  const pages = new ResultPages();
  const context = { cwd: options.cwd, sessionId: 'mcp-' + randomUUID() };
  server.server.onclose = () => pages.dispose();
  server.registerTool('invest_action', {
    title: 'DSH 投资工作台',
    description,
    inputSchema: z.strictObject({
      name: z.string().min(1),
      args: z.record(z.string(), z.unknown()).optional(),
    }),
    annotations: { readOnlyHint: options.allow.size === 0, openWorldHint: true },
  }, async ({ name, args = {} }, { signal }) => {
    if (name === 'read_result') {
      const page = pages.read(args, context);
      return reply(page, !page.ok);
    }
    let dispatched = false;
    try {
      const { client, actions, token } = await openHost(options, signal);
      const available = actions.filter(action => permitted(action, options.allow));
      if (name === 'list_actions') {
        const input = listArgs.safeParse(args);
        if (!input.success) return failure('bad-args', 'list_actions 只接受可选的字符串 query。');
        const query = input.data.query?.toLowerCase() ?? '';
        const items = available.filter(item => (item.name + ' ' + item.title).toLowerCase().includes(query))
          .map(({ name, title, idempotency }) => ({ name, title, idempotency }));
        return reply({ ok: true, result: { actions: items } });
      }

      const view = name === 'view_action' ? viewArgs.safeParse(args) : undefined;
      if (view && !view.success) return failure('bad-args', 'view_action 需要 actionName。');
      const action = available.find(item => item.name === (view?.data.actionName ?? name));
      if (!action) return failure('action-unknown', '动作未注册或未授权，请先调用 list_actions。');
      if (view) {
        const detail = actionDetailOf(action);
        const links = detail.links?.filter(link => available.some(item => item.name === link));
        return reply({ ok: true, result: { ...detail, links } });
      }

      signal.throwIfAborted();
      dispatched = true;
      const result = await client.dispatch(action.name, args, context, {
        timeoutMs: effectiveActionTimeout(undefined, action.timeoutMs),
      });
      // 先脱敏再切页，快照中不保留原始凭据。续读沿用本连接的快照，不重新执行动作。
      const text = JSON.stringify(result, (key, value: unknown) => redactResult(key,
        typeof value === 'string' ? value.replaceAll(token, '[redacted]') : value));
      const safe = JSON.parse(text) as ActionResult;
      if (safe.ok && text.length > INLINE_CHARS) {
        const page = pages.first(safe.result, { ...context, signal });
        if (page === safe.result) {
          return failure('result-too-large', '动作已返回，但结果超过快照容量。请缩小查询范围，勿重复提交写操作。');
        }
        return reply({ ...safe, result: page }, rejected(safe));
      }
      return reply(safe, rejected(safe));
    } catch (error) {
      const code = error instanceof HostError ? error.kind : 'internal';
      if (code === 'auth') return failure(code, '工作台令牌缺失或已失效，请检查端点和 DSH_INVEST_TOKEN。');
      if (dispatched) return failure(code, '未收到有效结果，动作可能已执行。请先核实状态，勿直接重试。');
      if (code === 'incompatible') return failure(code, '工作台动作接口不兼容，请检查 dsh-invest 版本。');
      if (error instanceof HostError && !error.cause) return failure(code, error.message, code === 'unreachable');
      return failure(code, '无法读取动作清单，请确认本机 DSH 已启用投资工作台。', true);
    }
  });
  return server;
}
