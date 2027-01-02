/**
 * 脚本化的模型：给 e2e 一条**不依赖真实凭据**的「agent 输出」。
 *
 * 它只替换模型那一层 —— 会话、agent loop、`invest_action` 工具、风控与
 * 订单门都是真的。模型收到请求后按「历史里已经出现过几个 invest_action
 * tool_use」决定下一步，于是重试、额外请求都不会让它错位。
 *
 * 协议是 DeepSeek 适配器用的 Messages SSE：`data: {event}\n\n`（带 `event:` 行
 * 也兼容，格式与 DeepSeek Harness 0.2.2-rc.3 的模型适配器测试一致）。请求形如
 * `{ messages, tools, stream: true }`，工具结果以
 * `{type:'tool_result', tool_use_id, content:[{type:'text'}]}` 回到下一轮。
 *
 * 用法（由 `scripts/e2e/run.mjs` 在 DSH_E2E_SCRIPTED_MODEL=1 时启动）：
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
 * `失败(码)` 是 invest_action 对工具层失败的渲染。模板卡的图表动作在页面
 * 同时写回文档时会撞上 stale-revision；真实 agent 会看码重试，这里也一样。
 * @param {unknown} messages - 请求体的 messages。
 * @returns {Set<string>} 失败调用的 tool_use_id。
 */
function failedCalls(messages) {
  const ids = new Set();
  if (!Array.isArray(messages)) return ids;
  for (const message of messages) {
    for (const block of blocksOf(message)) {
      if (block['type'] !== 'tool_result' || typeof block['tool_use_id'] !== 'string') continue;
      const content = block['content'];
      const text = Array.isArray(content)
        ? content
          .map((part) => (typeof part === 'object' && part !== null ? part['text'] : undefined))
          .filter((part) => typeof part === 'string')
          .join('\n')
        : typeof content === 'string' ? content : '';
      if (text.trimStart().startsWith('失败(')) ids.add(block['tool_use_id']);
    }
  }
  return ids;
}

/**
 * 已成功完成的 invest_action 数量。模板卡的回合是这个数，不是发出过的数：
 * 失败重试不能让后续步骤串位。
 * @param {unknown} messages - 请求体的 messages。
 * @returns {number} 成功调用数。
 */
function completedCallCount(messages) {
  const failed = failedCalls(messages);
  return issuedCalls(messages).filter((id) => !failed.has(id)).length;
}

/**
 * 最近一次 invest_action 的调用入参；失败后原样重试。
 * @param {unknown} messages - 请求体的 messages。
 * @returns {{ action: string, args: Record<string, unknown> } | undefined} 上一次调用。
 */
function lastActionOf(messages) {
  if (!Array.isArray(messages)) return undefined;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    for (const block of blocksOf(messages[index])) {
      if (block['type'] !== 'tool_use' || block['name'] !== 'invest_action') continue;
      const input = block['input'];
      if (typeof input !== 'object' || input === null) continue;
      if (typeof input['name'] === 'string') {
        const args = input['args'];
        return {
          action: input['name'],
          args: typeof args === 'object' && args !== null ? args : {},
        };
      }
    }
  }
  return undefined;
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

/** 从历史里找模板卡的痕迹：模板卡的 prompt 是用户原话，直接认标题即可。 */
function templateOf(messages) {
  const text = JSON.stringify(messages ?? '');
  if (text.includes('盯住一只票') || text.includes('Watch one name')) return 'watch';
  if (text.includes('先纸面盘跑一周') || text.includes('Paper-trade for a week')) return 'paper';
  if (text.includes('BB + MACD + 我画的线') || text.includes('BB + MACD + a line I drew')) return 'chart';
  return undefined;
}

/** 上一轮工具结果里的最后一根 bar（画线锚点用）。 */
function lastBar(messages) {
  const text = lastToolResult(messages);
  if (typeof text !== 'string') return undefined;
  try {
    const body = JSON.parse(text);
    const bars = Array.isArray(body?.bars) ? body.bars : [];
    const bar = bars.at(-1);
    return typeof bar?.time === 'number' && typeof bar?.close === 'number' ? bar : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 模板一：盯住一只票。顺序固定：开面板 → 600519 日线 → MA → 读 bar → 建 3% 价格预警。
 *
 * 报警周期用 60 分钟：价格预警只支持 1m–1h，日线图与预警周期刻意分开。
 */
function watchTemplateCall(messages) {
  const count = completedCallCount(messages);
  const ma = '//@version=6\nindicator("MA 20")\nplot(ta.sma(close, 20), "MA20", color.orange)';
  if (count === 0) return { action: 'list_actions', args: { autoOpenPath: 'chart' } };
  if (count === 1) return { action: 'chart.set_instrument', args: { instrument: { venue: 'tencent', market: 'stock', ticker: '600519' } } };
  if (count === 2) return { action: 'chart.set_timeframe', args: { timeframe: 'D' } };
  if (count === 3) return { action: 'chart.apply_script', args: { scriptSource: ma, title: 'MA 20' } };
  if (count === 4) return { action: 'chart.read_bars', args: { limit: 2 } };
  if (count === 5) {
    const bar = lastBar(messages);
    const close = bar?.close ?? 1400;
    const level = Math.round(close * 0.97 * 100) / 100;
    return {
      action: 'schedule.price_alert.create',
      args: {
        title: '600519 跌破 3%',
        rule: { instrument: { venue: 'tencent', ticker: '600519', market: 'stock' }, timeframe: '1h', direction: 'below', level },
      },
    };
  }
  return undefined;
}

/** 模板二：paper 会话。顺序固定：开面板 → 建策略 → 起 paper 执行会话。 */
function paperTemplateCall(messages) {
  // 绑定入口的回归用例可能在同一工作区重试，不能再次创建同名策略。
  const binding = JSON.stringify(messages).match(/e2e-binding-([a-z0-9]+)/)?.[1];
  const suffix = binding ? '_' + binding : '';
  const slug = binding ? 'template-paper-' + binding : 'template-paper';
  const count = completedCallCount(messages);
  if (count === 0) return { action: 'list_actions', args: { autoOpenPath: 'strategy' } };
  if (count === 1) {
    return {
      action: 'strategy.create',
      args: {
        strategyId: 'strat_template_paper' + suffix,
        slug,
        name: '纸面盘 · BTC/USDT 永续 1 小时',
        markdown: '# 纸面盘 · BTC/USDT 永续 1 小时\n\n先把执行会话跑起来；策略细节留到会话里。\n',
        riskRuleId: 'full-access',
        riskRuleConfig: { limits: { maxOrderNotional: 1000, instrumentAllowlist: [{ venue: 'binance', ticker: 'BTC/USDT' }] } },
        sourceIds: ['binance'],
      },
    };
  }
  if (count === 2) {
    return {
      action: 'executor.create',
      args: {
        strategyId: 'strat_template_paper' + suffix,
        purpose: 'strategy',
        riskMode: 'full-access',
        accounts: [{
          executorId: 'paper:binance:linear-usdt',
          pluginId: 'binance',
          kind: 'perp',
          mode: 'paper',
          venue: 'binance',
          accountId: `paper:${slug}:paper-binance-linear-usdt`,
          accountRef: `paper:${slug}:paper:binance:linear-usdt`,
          initialCash: 10000,
          leverage: 5,
          marginMode: 'cross',
          positionMode: 'one-way',
          // header 的标的必须是结构字段（venue/ticker/market），不能再传旧的三段字符串。
          instruments: [{ venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT' }],
        }],
      },
    };
  }
  return undefined;
}

/** 模板三：一句话出图。顺序固定：开面板 → BB → MACD → 读两根 bar → 画一条线。 */
function chartTemplateCall(messages) {
  const count = completedCallCount(messages);
  const bollinger = '//@version=6\nindicator("Bollinger Bands")\nbasis = ta.sma(close, 20)\ndev = ta.stdev(close, 20)\nplot(basis, "Basis", color.blue)\nplot(basis + 2 * dev, "Upper", color.gray)\nplot(basis - 2 * dev, "Lower", color.gray)';
  const macd = '//@version=6\nindicator("MACD")\nfast = ta.ema(close, 12)\nslow = ta.ema(close, 26)\nmacd = fast - slow\nsignal = ta.ema(macd, 9)\nplot(macd, "MACD", color.blue)\nplot(signal, "Signal", color.orange)';
  if (count === 0) return { action: 'list_actions', args: { autoOpenPath: 'chart' } };
  if (count === 1) return { action: 'chart.apply_script', args: { scriptSource: bollinger, title: 'Bollinger Bands (BB)' } };
  if (count === 2) return { action: 'chart.apply_script', args: { scriptSource: macd, title: 'MACD' } };
  if (count === 3) return { action: 'chart.read_bars', args: { limit: 2 } };
  if (count === 4) {
    const bar = lastBar(messages);
    return {
      action: 'chart.add_drawing',
      args: {
        drawingType: 'hline',
        points: [{ time: bar?.time ?? Date.now(), price: bar?.close ?? 60000 }],
        label: '我画的线',
        color: '#2962ff',
      },
    };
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
  // Pine 信号故事只验证「信号进了 agent 会话」；注入正文带这个标记时直接收尾。
  if (JSON.stringify(messages ?? '').includes('e2e-pine')) return undefined;
  // 模板卡的故事走各自固定的回合，不参与下面的账户/策略/下单脚本。
  const template = templateOf(messages);
  if (template !== undefined) {
    const last = lastToolResult(messages);
    if (typeof last === 'string' && last.trimStart().startsWith('失败(')) {
      const retry = lastActionOf(messages);
      if (retry !== undefined) return retry;
    }
  }
  if (template === 'watch') return watchTemplateCall(messages);
  if (template === 'paper') return paperTemplateCall(messages);
  if (template === 'chart') return chartTemplateCall(messages);
  const calls = issuedCalls(messages);
  const last = lastToolResult(messages);
  // 诊断用标记：只影响带 `mux-e5` 的那条故事（见 e2e/packages/core/mux/06）。
  if (JSON.stringify(messages ?? '').includes('mux-e5')) {
    if (calls.length === 0) return { action: 'chart.screenshot', args: {} };
    return undefined;
  }
  const list = { action: 'list_actions', args: { autoOpenPath: 'strategy' } };
  // 还没有调用、或还没有结果（首轮）→ 先开面板。
  if (calls.length === 0 || last === undefined) return list;
  // 客户端 shell 还没连上时导航是 no-op（broker 的 connected=false），重试一次。
  if (/"connected"\s*:\s*false/.test(last)) return list;
  if (last.includes('"groups"')) {
    return {
      action: 'strategy.create',
      args: {
        strategyId: STRATEGY_ID,
        name: STRATEGY_NAME,
        slug: SCRIPTED_TOKEN,
        markdown: `# ${STRATEGY_NAME}\n\n只做 BTC/USDT：突破时买入 0.001，风控用 full-access。\n`,
        riskRuleId: 'full-access',
        riskRuleConfig: { limits: { maxOrderNotional: 100, instrumentAllowlist: [{ venue: 'binance', ticker: 'BTC/USDT' }] } },
        sourceIds: ['binance'],
      },
    };
  }
  if (last.includes(`"strategyId":"${STRATEGY_ID}"`) && !last.includes('executorSessionId')) {
    // paper 账户随 Executor Session 自带（不再有全局 paper 账户）。
    return {
      action: 'executor.create',
      args: {
        strategyId: STRATEGY_ID,
        purpose: 'strategy',
        riskMode: 'full-access',
        accounts: [{
          executorId: 'paper:binance:spot',
          pluginId: 'binance',
          kind: 'spot',
          mode: 'paper',
          venue: 'binance',
          accountId: ACCOUNT_ID,
          accountRef: `paper:${SCRIPTED_TOKEN}:paper:binance:spot`,
          instruments: [{ venue: 'binance', market: 'spot', ticker: 'BTC/USDT' }],
          initialCash: 10000,
        }],
      },
    };
  }
  const executorSessionId = findExecutorSessionId(messages);
  // 大结果以 json-parts 分页送达(`"path":["executorSessionId"],"value":"es_…"`),
  // 不再有普通 JSON 的 `"executorSessionId":"es_…"` 形态。
  const createdSession = last.includes('executorSessionId') && /es_[0-9a-z]{6,}/.test(last)
    && !/"ok"\s*:\s*true/.test(last);
  if (createdSession) {
    return {
      action: 'executor.submit',
      args: {
        executorSessionId: executorSessionId ?? 'pending',
        actionName: 'order.place',
        target: {
          kind: 'executor', executorId: 'paper:binance:spot', accountId: ACCOUNT_ID,
          pluginId: 'binance', mode: 'paper', kindLabel: 'spot',
        },
        actionArgs: {
          instrument: { venue: 'binance', ticker: 'BTC/USDT', market: 'spot' },
          side: 'buy', type: 'market', qty: '0.001', referencePrice: '60000',
        },
        admission: 'immediate',
        rationale: 'scripted-agent breakout',
      },
    };
  }
  return undefined;
}

/** 一条 SSE 事件（客户端两种写法都吃）。 */
function sse(event) {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/** 收尾文本：模板卡各说各的产出，非模板故事仍用 paper 那条。 */
function finalTextOf(messages) {
  if (JSON.stringify(messages ?? '').includes('e2e-pine')) return '收到 Pine 信号。';
  const template = templateOf(messages);
  if (template === 'watch') return '已把 600519 的日线画出来，加了一条 MA，并建好一条跌破 3% 的价格预警。';
  if (template === 'chart') return '已在图上加好 BB、MACD 和一条画线。';
  return '已按要求建好 paper 账户、策略与 Executor Session，并成交 0.001 BTC/USDT。';
}

/**
 * 把「下一步」写成 Messages 流。
 * @param {{action: string, args: Record<string, unknown>} | undefined} call - 工具调用或总结。
 * @param {{toolUseId: string}} ids - 本次调用要用的 id。
 * @param {string} finalText - 收尾文本（模板卡各说各的产出）。
 * @returns {string} 完整的 SSE 响应体。
 */
function streamFor(call, ids, finalText) {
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
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: finalText } },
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
 * @param {{log?: (line: string) => void, respond?: (messages: object[], tools: object[]) => {action: string, args: object} | undefined}} [options] - 可选日志出口。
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
      const exhausted = templateOf(body.messages) === 'paper' && failedCalls(body.messages).size >= 3;
      const call = options.respond ? options.respond(body.messages, body.tools) : exhausted ? undefined : callFor(body.messages);
      log(`[scripted-model] #${String(count)} calls=${String(calls.length)} → ${call?.action ?? '(final text)'}`);
      const send = () => {
        if (response.destroyed) return;
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        });
        response.end(streamFor(call, { toolUseId: `call_${String(calls.length + 1)}` }, options.respond ? 'Done' : exhausted ? '纸面盘脚本连续失败，已停止重试。' : finalTextOf(body.messages)));
      };
      /*
       * 模板三的图表动作（BB → MACD → read_bars → 画线）是连续写同一份文档。
       * 假模型零延迟连发，比真实模型快一个量级，会落进页面 150ms 防抖写回的
       * 窗口里；按真实模型的往返节奏隔开，页面才来得及确认每一步。
       */
      const pace = !options.respond && call !== undefined && templateOf(body.messages) === 'chart'
        && calls.length >= 1 ? 1_000 : 0;
      if (pace > 0) setTimeout(send, pace); else send();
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
