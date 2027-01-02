import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { startScriptedModel } from '../fixtures/scripted-model.mjs';

export async function eventually(probe, description) {
  for (let attempt = 0; attempt < 180; attempt++) {
    const result = await probe();
    if (result) return result;
    await delay(100);
  }
  throw Error('timeout: ' + description);
}

// Use DSH's actual SessionController, agent loop and invest_action, replacing only inference.
export async function agentDriver() {
  const calls = new Map();
  const deliveries = [];
  const receipts = [];
  const secrets = new Set();
  let leaked = false;
  const model = await startScriptedModel({
    respond(messages, tools) {
      const serialized = JSON.stringify(messages);
      if ([...secrets].some(secret => serialized.includes(secret))) leaked = true;
      if (!tools?.some(tool => tool.name === 'invest_action')) return;
      const last = messages.at(-1);
      if (last?.role !== 'user' || !Array.isArray(last.content)) return;
      const prompt = last.content.filter(block => block.type === 'text').map(block => block.text).join('\n');
      const reply = last.content.find(block => block.type === 'tool_result');
      if (reply) {
        const previous = JSON.stringify(messages.slice(0, -1));
        const requestId = [...calls.keys()].reverse().find(marker => previous.includes(marker));
        if (requestId) calls.get(requestId).result = reply;
        return;
      }
      const requestId = [...calls.keys()].find(marker => prompt.includes(marker));
      if (requestId) return calls.get(requestId).command;
      const message = last.content.find(part => part.text?.includes('"sender":"strategy"'));
      if (message) {
        const matches = message.text.match(/\{[^\n]*"sender":"strategy"[^\n]*\}/);
        if (matches) {
          const delivered = JSON.parse(matches[0]);
          const agent = JSON.stringify(messages.slice(0, -1)).match(/paper-agent-(a1|a2)-/)?.[1];
          deliveries.push({ actionId: delivered.actionId, agent, recipient: delivered.agentSessionId });
        }
      }
    },
  });
  async function create(host, name) {
    const { sessionId } = await host.sessionRpc('create', { cwd: host.workspace });
    async function invoke(action, args, expectFailure = false) {
      const marker = 'paper-agent-' + name + '-' + crypto.randomUUID();
      const record = { command: { action, args } };
      calls.set(marker, record);
      await host.sessionRpc('prompt', { sessionId, requestId: crypto.randomUUID(), mode: 'queue',
        content: [{ type: 'text', text: marker }], clientTimeZone: 'UTC' });
      const reply = await eventually(() => record.result, name + ' ' + action);
      const text = reply.content.map(part => part.text).join('');
      // 目录等成功结果中可能包含单个来源的失败消息，判定只看工具回执。
      const failed = !!reply.is_error || text.startsWith('失败(');
      receipts.push({ name, action, executorSessionId: args.executorSessionId ?? args.sessionId, actionId: args.actionId, failed });
      assert.equal(failed, expectFailure, name + ' ' + action + ' ' + (action === 'executor.api_key.create' ? '' : text.slice(0, 150)));
      return text;
    }
    return { sessionId, invoke };
  }
  return { model, create, deliveries, receipts, secrets, verify() { assert(!leaked, 'session key reached conversation'); } };
}
