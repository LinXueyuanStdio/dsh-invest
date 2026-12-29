import type { IO } from './attach.ts';
import type { GlobalFlags } from './flags.ts';

const reads: ReadonlyMap<string, string> = new Map([
  ['executor.read_snapshot', ''], ['executor.list_actions', 'actions'], ['executor.list_inbox', 'inbox'],
  ['executor.list_events', 'events'], ['executor.read_order_form', 'order-form'], ['executor.read_market', 'market'],
  ['executor.list_orders', 'orders'], ['executor.list_fills', 'fills'], ['executor.list_ledger_entries', 'ledger'],
]);
const writes: ReadonlyMap<string, string> = new Map([
  ['executor.report', 'report'], ['executor.submit', 'actions'], ['executor.link', 'link'], ['executor.unlink', 'unlink'],
  ['executor.reconcile', 'reconcile'], ['executor.subscribe', 'subscribe'], ['executor.unsubscribe', 'unsubscribe'],
]);

/** A session key must never reach host discovery, a spawned process, a redirect or the generic /actions route. */
export async function callExecutor(name: string, raw: readonly string[], globals: GlobalFlags, io: IO) {
  const key = io.env.EXECUTOR_SESSION_API_KEY;
  const origin = io.env.DSH_INVEST_URL;
  const strategySessionId = io.env.DSH_STRATEGY_SESSION_ID;
  if (!key || !origin || !strategySessionId || globals.token || globals.endpoint || globals.workspace ||
    (globals.url && globals.url !== origin)) throw new Error('需要 DSH_INVEST_URL、EXECUTOR_SESSION_API_KEY 和 DSH_STRATEGY_SESSION_ID，禁止覆盖目标。');
  let url: URL;
  try { url = new URL(origin); } catch { throw new Error('无效的 DSH_INVEST_URL'); }
  if (url.origin !== origin || (url.protocol !== 'https:' && !(url.protocol === 'http:' &&
    ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)))) throw new Error('远程执行会话必须通过 HTTPS 访问');
  const path = reads.get(name) ?? writes.get(name);
  if (path === undefined || raw.length !== 2 || raw[0] !== '--args') throw new Error('用法：call executor.<动作> --args <json>');
  let input: Record<string, unknown>;
  try { input = JSON.parse(raw[1]!); } catch { throw new Error('需要 JSON 对象'); }
  const { executorSessionId, ...args } = input ?? {};
  if (typeof executorSessionId !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(executorSessionId)) throw new Error('需要 executorSessionId');
  url.pathname = '/dsh-invest/executor-sessions/' + executorSessionId + (path ? '/' + path : '');
  const read = reads.has(name);
  if (read) for (const [field, value] of Object.entries(args)) {
    url.searchParams.set(field, typeof value === 'string' ? value : JSON.stringify(value));
  }
  const response = await (io.fetchImpl ?? fetch)(url, {
    method: read ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(globals.timeoutMs ?? 30_000),
    headers: { authorization: 'Bearer ' + key, 'x-strategy-session-id': strategySessionId, 'content-type': 'application/json' },
    ...(read ? {} : { body: JSON.stringify(args) }),
  }).catch(() => { throw new Error('执行会话连接失败，结果未知，请先查证'); });
  const result: unknown = await response.json().catch(() => { throw new Error('执行会话响应无效'); });
  if (!response.ok) {
    const code = (result as { code?: unknown } | null)?.code;
    throw new Error('执行会话拒绝请求 ' + String(response.status) +
      (typeof code === 'string' && /^[a-z-]+$/.test(code) ? ' ' + code : ''));
  }
  return result;
}
