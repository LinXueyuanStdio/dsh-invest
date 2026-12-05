import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChatView } from '../src/ChatView.tsx';
import { createConversationController } from '../src/conversation-core/index.ts';
import { translatorFor } from '../src/i18n.ts';
import { SESSION_UI_CSS } from '../src/styles.ts';
import { sessionView } from './helpers.ts';
import type { ExecutorSessionView } from 'dsh-invest-executor-api';

export type ChatCaseId = 'main' | 'risk' | 'rejected' | 'approval' | 'reconcile' | 'stop' | 'external' | 'agent' | 'agentOffline' | 'failed';

export interface ChatCase {
  readonly id: ChatCaseId;
  readonly label: string;
  readonly view: ExecutorSessionView;
  readonly expectKind?: string;
  readonly expectText: readonly string[];
}

const base = sessionView();
const at = Date.now() - 60_000;
const approval = { ...base.approvals[0]!, deadline: at + 303_000 };
const ended = { turn: 1, anchorSeq: 1, turnSeq: 2, tickSeq: 1, time: at, endSeq: 9, status: 'closed' as const };
const open = { turn: 2, anchorSeq: 10, turnSeq: 11, tickSeq: 10, time: at + 10_000, status: 'open' as const };
const ended2 = { turn: 2, anchorSeq: 20, turnSeq: 21, tickSeq: 20, time: at + 20_000, endSeq: 29, status: 'closed' as const };
const open3 = { turn: 3, anchorSeq: 30, turnSeq: 31, tickSeq: 30, time: at + 40_000, status: 'open' as const };
const event = (seq: number, type: string, data: Record<string, unknown>, time = at + seq * 1_000) => ({ seq, time, type, data });
const start = (turn: number, time = at) => event(2, 'cycle/start', { cycleId: `cy_${turn}`, turn, stimulus: { cause: 'schedule' } }, time);
const end = (turn: number, time = at + 8_000) => event(9, 'cycle/end', { cycleId: `cy_${turn}`, turn, reason: 'completed' }, time);
const action = event(3, 'action/call', {
  actionId: 'act-2', name: 'order.place', actor: 'human', admission: 'next-step', turn: 1,
  target: { kind: 'executor', executorId: 'live:longbridge:stock', accountId: 'a3' },
  args: { instrument: '0700.HK', side: 'buy', type: 'limit', qty: '100', price: '380.20' },
});
const request = event(4, 'approval/request', { approvalId: 'ap-1', actionId: 'act-2', policyId: 'human-approval', dueAt: at + 300_000, turn: 1 });
const order = event(5, 'order/ack', { clientOrderId: 'c-1', orderId: 'o-1', executorId: 'live:longbridge:stock', accountId: 'a3', mode: 'live', instrument: '0700.HK', side: 'buy', qty: '100', price: '380.20', status: 'ack', turn: 1 });
const fill = event(6, 'fill/fill', { fillId: 'f-1', orderId: 'o-1', executorId: 'live:longbridge:stock', accountId: 'a3', mode: 'live', instrument: '0700.HK', qty: '100', price: '380.20', fee: '5.09', source: 'session', turn: 1 });
const normalTurn = [start(1), action, request, order, fill, end(1)];
const secondTurn = [
  event(21, 'cycle/start', { cycleId: 'cy_2', turn: 2, stimulus: { cause: 'bar', barCount: 12 } }, at + 20_000),
  event(29, 'cycle/end', { cycleId: 'cy_2', turn: 2, reason: 'completed' }, at + 28_000),
];
const thirdStart = event(31, 'cycle/start', { cycleId: 'cy_3', turn: 3, stimulus: { cause: 'schedule' } }, at + 40_000);

function view(overrides: Partial<ExecutorSessionView>): ExecutorSessionView {
  return { ...base, turns: [ended], activity: normalTurn, approvals: [approval], inbox: [], ...overrides };
}

const rejected = { ...approval, outcome: 'rejected' as const, decidedBy: 'human' };
const drift = event(7, 'reconcile/drift', { field: 'qty', local: '1.20', venue: '0.80', executorId: 'live:longbridge:stock', accountId: 'a3', turn: 1 });
const driftView = { status: 'drift' as const, driftId: 'd1', decision: 'adopt' as const, policyId: 'p', executorId: 'live:longbridge:stock', accountId: 'a3', diff: [{ field: 'qty', local: '1.20', external: '0.80' }], outstanding: true, seq: 7 };
const reconcileFailed = event(8, 'reconcile/failed', { executorId: 'live:longbridge:stock', accountId: 'a3', reason: '仓位可能过期' });
const risk = event(8, 'risk/kill-switch', { latched: true, reason: '日内回撤超过上限', turn: 1 });
const stopped = event(9, 'session/stopped', { reason: 'user', turn: 1 });
const failed = event(9, 'session/failed', { code: 'executor-crashed', reason: '执行器连接中断', turn: 1 });
const injectDelivered = { injectionId: 'inj-1', subscriptionId: 'sub-1', agentSessionId: 'agent-1', source: { kind: 'reconcile', key: 'd1' }, messageId: 'm-1', status: 'sent' as const, agentSeq: 4, preparedAt: at + 7_000 };
const injectFailedView = { ...injectDelivered, status: 'failed' as const, reason: 'agent offline' };
const delivered = event(7, 'inject/delivered', { injectionId: 'inj-1', subscriptionId: 'sub-1', agentSessionId: 'agent-1', agentSeq: 4, source: { kind: 'reconcile', key: 'drift-1' }, messageId: 'm-1', digest: 'd', text: '请核对', turn: 1 });
const injectFailed = event(7, 'inject/failed', { injectionId: 'inj-1', subscriptionId: 'sub-1', agentSessionId: 'agent-1', reason: 'agent offline', source: { kind: 'reconcile', key: 'drift-1' }, messageId: 'm-1', digest: 'd', text: '请核对', turn: 1 });

export const CHAT_CASES: readonly ChatCase[] = [
  { id: 'main', label: '主路径', view: view({ status: 'running', turns: [ended, ended2, open3], activity: [...normalTurn, ...secondTurn, thirdStart] }), expectKind: 'approval', expectText: ['执行会话已启动', '待审批', '已受理'] },
  { id: 'risk', label: '风控拦截', view: view({ approvals: [], activity: [start(1), risk, end(1, at + 8_000)] }), expectKind: 'system', expectText: ['风控', '日内回撤'] },
  { id: 'rejected', label: '审批拒绝', view: view({ approvals: [rejected] }), expectKind: 'approval', expectText: ['已拒绝', '0700.HK'] },
  { id: 'approval', label: '待审批', view: view({ approvals: [approval] }), expectKind: 'approval', expectText: ['待审批', '去底部审批'] },
  { id: 'reconcile', label: '对账差异', view: view({ approvals: [], reconcile: [driftView], activity: [start(1), drift, end(1)] }), expectKind: 'reconcile', expectText: ['对账', '1.20', '0.80'] },
  { id: 'stop', label: '会话停止', view: view({ status: 'stopped', approvals: [], activity: [event(2, 'cycle/start', { cycleId: 'cy_1', turn: 1, stimulus: { cause: 'manual' } }, at), stopped, end(1)] }), expectText: ['已停止'] },
  { id: 'external', label: '外部成交', view: view({ approvals: [], activity: [start(1), { ...fill, data: { ...fill.data, source: 'external' } }, end(1)] }), expectKind: 'venue', expectText: ['已成交', '0700.HK'] },
  { id: 'agent', label: 'Agent 已接管', view: view({ approvals: [], reconcile: [driftView], injects: [injectDelivered], activity: [start(1), drift, delivered, end(1)] }), expectKind: 'agent', expectText: ['Agent', '处理中', '发现对账差异', '查看 Agent 会话'] },
  { id: 'agentOffline', label: 'Agent 离线', view: view({ approvals: [], reconcile: [driftView], injects: [injectFailedView], activity: [start(1), drift, injectFailed, end(1)] }), expectKind: 'agent', expectText: ['Agent', '投递失败', '发现对账差异', '查看 Agent 会话'] },
  { id: 'failed', label: '执行失败', view: view({ status: 'failed', approvals: [], activity: [event(2, 'cycle/start', { cycleId: 'cy_1', turn: 1, stimulus: { cause: 'error' } }, at), failed, reconcileFailed] }), expectKind: 'system', expectText: ['失败', '执行会话失败'] },
];

export function renderCaseDocument(testCase: ChatCase): string {
  const t = translatorFor('zh');
  const conversation = createConversationController(testCase.view.activity ?? [], testCase.view.turns ?? []).snapshot();
  const activity = testCase.view.activity ?? [];
  const chatHistory = {
    activity, firstSeq: 1, hasMore: false, totalEvents: activity.length, loadedEvents: activity.length,
    status: 'idle' as const, loadOlder: async () => {}, loadThrough: async () => {}, consumeOlder: () => false, retry: async () => {},
  };
  const rendered = renderToStaticMarkup(createElement('div', {
    className: 'dsh-invest-executor-session',
    style: { width: 760, height: 760, overflow: 'hidden', background: 'var(--ex-bg)', padding: 12 },
  }, createElement(ChatView, { view: testCase.view, mode: 'detailed', onMode: () => {}, t, conversation, chatHistory, onFocusApproval: () => {}, onOpenAgentSession: () => {} })));
  return `<!doctype html><html lang="zh" data-theme="light"><head><meta charset="utf-8"><style>:root{--dsw-alias-bg-base:#e9eef5;--dsw-alias-bg-layer-1:#fff;--dsw-alias-bg-layer-2:#f3f7fb;--dsw-alias-bg-layer-3:#e8eff7;--dsw-alias-border-l2:#e1e9f2;--dsw-alias-border-l3:#cbd8e6;--dsw-alias-label-primary:#0f1720;--dsw-alias-label-secondary:#526274;--dsw-alias-label-tertiary:#7c8b9c;--dsw-alias-state-success-primary:#4dcd5e;--dsw-alias-state-error-primary:#e5534b;--dsw-alias-state-warn-primary:#e8a33a;--dsw-alias-state-business-primary:#3390ec;}${SESSION_UI_CSS}\nhtml,body{margin:0;background:#e9eef5;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif}</style></head><body>${rendered}</body></html>`;
}
