/**
 * 脚本化的模型：给 e2e 一条**不依赖真实凭据**的「agent 输出」。
 *
 * 它只替换模型那一层 —— 会话、agent loop、`invest_action` 工具、风控与
 * 订单门都是真的。模型收到请求后按「历史里已经出现过几个 invest_action
 * tool_use」决定下一步，于是重试、额外请求都不会让它错位。
 *
 * 协议是 DeepSeek 适配器用的 Messages SSE：`data: {event}\n\n`（带 `event:` 行
 * 也兼容，见 harness 的 `llm-deepseek/tests/helpers.ts`）。请求形如
 * `{ messages, tools, stream: true }`，工具结果以
 * `{type:'tool_result', tool_use_id, content:[{type:'text'}]}` 回到下一轮。
 *
 * 用法（由 `scripts/e2e.mjs` 在 DSH_E2E_SCRIPTED_MODEL=1 时启动）：
 *   const model = await startScriptedModel();
 *   process.env.DEEPSEEK_BASE_URL = model.url;
 *   process.env.DEEPSEEK_API_KEY = 'scripted-key';
 *   … dsh web …；finally model.close();
 *
 * @module e2e/fixtures/scripted-model
 */

import { createServer } from 'node:http';

/** 脚本里用的固定标识：workspace 每次都是新的临时目录，不怕撞。 */
export const SCRIPTED_TOKEN = 'us14-scripted';
const ACCOUNT_ID = `acct_${SCRIPTED_TOKEN}`;
const ACCOUNT_LABEL = `${SCRIPTED_TOKEN}-acct`;
const STRATEGY_ID = `strat_${SCRIPTED_TOKEN}`;
const STRATEGY_NAME = `${SCRIPTED_TOKEN}-strategy`;

/**
 * 一条消息里的全部内容块。
 * @param {unknown} message - 请求里的 messages 项。
 * @returns {Array<Record<string, unknown>>} 内容块数组（非对象内容返回空）。
 */
function blocksOf(message) {
  if (typeof message !== 'object' || message === null) return [];
  const content = /** @type {{ content?: unknown }} */ (message).content;
  return Array.isArray(content)
    ? content.filter((block) => typeof block === 'object' && block !== null)
    : [];
}

/**
 * 历史里已经发出过的 invest_action 调用。
 * @param {unknown} messages - 请求体的 messages。
 * @returns {string[]} 调用 id，按出现顺序。
 */
function issuedCalls(messages) {
  if (!Array.isArray(messages)) return [];
  const ids = [];
  for (const message of messages) {
    for (const block of blocksOf(message)) {
      if (block['type'] === 'tool_use' && block['name'] === 'invest_action' && typeof block['id'] === 'string') {
        ids.push(block['id']);
      }
    }
  }
  return ids;
}

/**
 * 从工具结果里找 session.create 给的 executorSessionId。
 * @param {unknown} messages - 请求体的 messages。
 * @returns {string | undefined} `es_…`，没找到时 undefined。
 */
function findExecutorSessionId(messages) {
  if (!Array.isArray(messages)) return undefined;
  for (const message of messages) {
    for (const block of blocksOf(message)) {
      if (block['type'] !== 'tool_result') continue;
      const text = JSON.stringify(block['content'] ?? '');
      const match = /es_[0-9a-z]{6,}/.exec(text);
      if (match !== null) return match[0];
    }
  }
  return undefined;
}

/**
 * 最近一条工具结果的正文。
 * @param {unknown} messages - 请求体的 messages。
 * @returns {string | undefined} 文本；还没有工具结果时 undefined。
 */
function lastToolResult(messages) {
  if (!Array.isArray(messages)) return undefined;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    for (const block of blocksOf(messages[index])) {
      if (block['type'] !== 'tool_result') continue;
      const content = block['content'];
      if (Array.isArray(content)) {
        const text = content
          .map((part) => (typeof part === 'object' && part !== null ? part['text'] : undefined))
          .filter((part) => typeof part === 'string')
          .join('\n');
        return text;
      }
      return typeof content === 'string' ? content : JSON.stringify(content ?? '');
    }
  }
  return undefined;
}

/**
 * 根据**上一条工具结果**决定下一步，而不是按次数硬编码。
 *
 * 这样「客户端还没连上、导航被丢」时能重发 list_actions，工具重试也不会错位。
 * @param {unknown} messages - 请求体的 messages。
 * @returns {{action: string, args: Record<string, unknown>} | undefined} 下一步；undefined = 收尾文本。
 */
function callFor(messages) {
  const calls = issuedCalls(messages);
  const last = lastToolResult(messages);
  // 诊断用标记：只影响带 `mux-e5` 的那条故事（见 e2e/packages/core/mux/06）。
  if (JSON.stringify(messages ?? '').includes('mux-e5')) {
    if (calls.length === 0) return { action: 'chart.screenshot', args: {} };
    return undefined;
  }
  const list = { action: 'list_actions', args: { auto_open_path: 'strategy' } };
  // 还没有调用、或还没有结果（首轮）→ 先开面板。
  if (calls.length === 0 || last === undefined) return list;
  // 客户端 shell 还没连上时导航是 no-op（broker 的 connected=false），重试一次。
  if (/"connected"\s*:\s*false/.test(last)) return list;
  if (last.includes('"actions"')) {
    return {
      action: 'account.create',
      args: {
        id: ACCOUNT_ID,
        label: ACCOUNT_LABEL,
        mode: 'paper',
        balance: 10_000,
      },
    };
  }
  if (last.includes(`"id":"${ACCOUNT_ID}"`)) {
    return {
      action: 'strategy.create',
      args: {
        id: STRATEGY_ID,
        name: STRATEGY_NAME,
        slug: SCRIPTED_TOKEN,
        document: `# ${STRATEGY_NAME}\n\n只做 BTC/USDT：突破时买入 0.001，风控用 full-access。\n`,
        riskRuleId: 'full-access',
        riskRuleConfig: { limits: { maxOrderNotional: 100, symbolAllowlist: ['BTC/USDT'] } },
        sourceIds: ['binance'],
      },
    };
  }
  if (last.includes(`"id":"${STRATEGY_ID}"`)) {
    return {
      action: 'session.create',
      args: {
        strategyId: STRATEGY_ID,
        accountId: ACCOUNT_ID,
        name: `${SCRIPTED_TOKEN} session`,
        slug: `${SCRIPTED_TOKEN}-session`,
      },
    };
  }
  const executorSessionId = findExecutorSessionId(messages);
  // session.start 的结果同样带 executor session id；先认「已经 running」，否则会重复 start。
  if (last.includes('"status":"running"')) {
    return {
      action: 'trade.place',
      args: {
        executorSessionId: executorSessionId ?? 'pending',
        instrumentId: 'BTC/USDT',
        side: 'buy',
        type: 'market',
        qty: 0.001,
        referencePrice: 60_000,
        basis: 'scripted-agent',
      },
    };
  }
  if (executorSessionId !== undefined && last.includes(`"id":"${executorSessionId}"`)) {
    return { action: 'session.start', args: { executorSessionId } };
  }
  return undefined;
}

/** 一条 SSE 事件（客户端两种写法都吃）。 */
function sse(event) {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/**
 * 把「下一步」写成 Messages 流。
 * @param {{action: string, args: Record<string, unknown>} | undefined} call - 工具调用或总结。
 * @param {{toolUseId: string}} ids - 本次调用要用的 id。
 * @returns {string} 完整的 SSE 响应体。
 */
function streamFor(call, ids) {
  const start = {
    type: 'message_start',
    message: { id: `msg_${ids.toolUseId}`, model: 'deepseek-flash', usage: { input_tokens: 1, output_tokens: 0 } },
  };
  const finish = [
    { type: 'message_delta', delta: { stop_reason: call === undefined ? 'end_turn' : 'tool_use' }, usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ];
  if (call === undefined) {
    return [
      start,
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '已按要求建好 paper 账户、策略与 Executor Session，并成交 0.001 BTC/USDT。' } },
      { type: 'content_block_stop', index: 0 },
      ...finish,
    ].map(sse).join('');
  }
  const input = JSON.stringify({ name: call.action, args: call.args });
  return [
    start,
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: ids.toolUseId, name: 'invest_action', input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: input } },
    { type: 'content_block_stop', index: 0 },
    ...finish,
  ].map(sse).join('');
}

/**
 * 起一个脚本化模型服务。
 * @param {{log?: (line: string) => void}} [options] - 可选日志出口。
 * @returns {Promise<{url: string, close: () => Promise<void>, requests: () => number}>} 服务句柄。
 */
export async function startScriptedModel(options = {}) {
  const log = options.log ?? (() => {});
  let count = 0;
  const server = createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => { chunks.push(chunk); });
    request.on('end', () => {
      const path = (request.url ?? '/').split('?')[0] ?? '/';
      if (!path.endsWith('/messages')) {
        response.writeHead(404, { 'content-type': 'application/json' });
        response.end('{"error":"not found"}');
        return;
      }
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        response.writeHead(400, { 'content-type': 'application/json' });
        response.end('{"error":"bad json"}');
        return;
      }
      count += 1;
      const calls = issuedCalls(body.messages);
      const call = callFor(body.messages);
      log(`[scripted-model] #${String(count)} calls=${String(calls.length)} → ${call?.action ?? '(final text)'}`);
      response.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      response.end(streamFor(call, { toolUseId: `call_${String(calls.length + 1)}` }));
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { resolve(); });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('scripted model: no port');
  return {
    url: `http://127.0.0.1:${String(address.port)}`,
    requests: () => count,
    close: async () => new Promise((resolve) => { server.close(() => { resolve(); }); }),
  };
}
