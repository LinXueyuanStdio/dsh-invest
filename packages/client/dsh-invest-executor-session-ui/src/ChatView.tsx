import { ACTION_LABELS, ApprovalThread } from 'dsh-invest-executor-action-ui';
import type { ActivityEventView, ApprovalView, ExecutorSessionView } from 'dsh-invest-executor-api';
import type { Translate } from './i18n.ts';
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';

/** SSR（测试里的 renderToStaticMarkup）没有 layout 阶段；退回 useEffect 避免警告。 */
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
import { executorLabel, executorName, fillSourceLabel, orderStatusLabel } from './labels.ts';
import type { ChatMode } from './state.ts';

export type ChatTone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

/** 气泡内的一格事实；空值不渲染，所以构造时可以放心先算再滤。 */
export interface ChatField {
  readonly label: string;
  readonly value: string;
  readonly tone?: ChatTone;
}

/** 成交进度：文字负责说清哪一笔，比例只负责条形长度。 */
export interface ChatFill {
  readonly text: string;
  readonly pct: number;
  readonly value?: string;
}

export type ChatPriority = 'high' | 'normal' | 'low';

export interface ChatRow {
  readonly id: string;
  readonly kind: 'user' | 'agent' | 'venue' | 'session' | 'system' | 'approval' | 'reconcile' | 'turn';
  /** 平衡/精简的折叠判据；高优先级在两种模式下都不折。 */
  readonly priority: ChatPriority;
  readonly time: number;
  readonly title: string;
  readonly body?: string;
  readonly actionId?: string;
  /** 气泡左上角的那行等宽元信息（执行器、准入、动作 id……）。 */
  readonly event?: string;
  readonly status?: { readonly label: string; readonly tone: ChatTone };
  readonly meta?: readonly string[];
  readonly fields?: readonly ChatField[];
  readonly fill?: ChatFill;
  readonly tone?: ChatTone;
}

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function text(value: unknown): string { return typeof value === 'string' ? value : ''; }
function scalar(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

const ACTOR_LABEL: Readonly<Record<string, string>> = {
  human: '人工', agent: 'Agent', loop: '循环', automation: '自动',
};
const ADMISSION_LABEL: Readonly<Record<string, string>> = {
  immediate: '立即', 'next-step': '下一步', 'next-turn': '下一轮', inject: '注入',
};
const POLICY_LABEL: Readonly<Record<string, string>> = {
  'human-approval': '人工审批', 'full-access': '完全权限', autonomous: '自主',
};
const REASON_LABEL: Readonly<Record<string, string>> = {
  completed: '正常完成', stopped: '被停止', error: '出错', timeout: '超时',
  abort: '被中止', aborted: '被中止', schedule: '按时钟推进', manual: '手动触发', restart: '重启后恢复',
};
const VERDICT_LABEL: Readonly<Record<string, string>> = {
  allow: '通过', pass: '通过', approve: '通过', warn: '有提醒', deny: '拦截', reject: '拒绝', block: '拦截',
};
const ACTION_RESULT_LABEL: Readonly<Record<string, string>> = {
  accepted: '已受理', rejected: '被拒绝', unknown: '状态未知', pending: '等待处理',
};
const ORDER_STATUS_TONE: Readonly<Record<string, ChatTone>> = {
  filled: 'ok', partial: 'warn', ack: 'info', submitted: 'info', new: 'info',
  canceled: 'muted', cancelled: 'muted', rejected: 'bad', unknown: 'warn', expired: 'muted',
};

function reasonText(value: unknown): string {
  const raw = text(value);
  if (raw === '') return '';
  return REASON_LABEL[raw] ?? '原因已记录';
}
function actionName(name: string): string { return ACTION_LABELS[name] ?? '交易动作'; }
function actorText(actor: string): string { return ACTOR_LABEL[actor] ?? '系统'; }
function admissionText(admission: string): string { return ADMISSION_LABEL[admission] ?? '下一步'; }
function policyText(policy: string): string { return POLICY_LABEL[policy] ?? '人工审批'; }
function sideText(side: unknown): string {
  if (side === 'buy') return '买入';
  if (side === 'sell') return '卖出';
  return scalar(side);
}
function typeText(type: unknown): string {
  if (type === 'limit') return '限价';
  if (type === 'market') return '市价';
  if (type === 'stop' || type === 'stop-market') return '条件委托';
  return scalar(type);
}
function sideTone(side: unknown): ChatTone | undefined {
  if (side === 'buy') return 'ok';
  if (side === 'sell') return 'bad';
  return undefined;
}
function field(label: string, value: unknown, tone?: ChatTone): ChatField | undefined {
  const rendered = scalar(value);
  return rendered === '' ? undefined : { label, value: rendered, ...(tone === undefined ? {} : { tone }) };
}
function compact(fields: readonly (ChatField | undefined)[]): readonly ChatField[] {
  return fields.filter((entry): entry is ChatField => entry !== undefined);
}
function metaOf(values: readonly (string | undefined)[]): readonly string[] {
  return values.filter((value): value is string => value !== undefined && value !== '');
}
function executorOf(view: ExecutorSessionView, executorId: string): string {
  const executor = view.executors.find((entry) => entry.executorId === executorId);
  return executor === undefined ? (executorId === '' ? '' : executorId) : executorLabel(executor);
}
function orderTitle(status: string, instrument: string): string {
  const target = instrument === '' ? '订单' : instrument;
  if (status === 'filled') return `${target} 全部成交`;
  if (status === 'partial') return `${target} 部分成交`;
  if (status === 'canceled' || status === 'cancelled') return `${target} 已撤销`;
  if (status === 'rejected') return `${target} 被拒绝`;
  if (status === 'unknown') return `${target} 等待核对`;
  return `${target} ${orderStatusLabel(status)}`;
}
function orderTone(status: string): ChatTone { return ORDER_STATUS_TONE[status] ?? 'info'; }

function actionFields(args: Record<string, unknown>): readonly ChatField[] {
  return compact([
    field('标的', args['instrument']),
    field('方向', sideText(args['side']), sideTone(args['side'])),
    field('类型', typeText(args['type'])),
    field('数量', args['qty']),
    field('价格', args['price'] ?? args['limitPrice']),
    field('止盈', args['takeProfit']),
    field('止损', args['stopLoss']),
  ]);
}

function sessionRow(event: ActivityEventView, view: ExecutorSessionView, data: Record<string, unknown>): ChatRow {
  // 会话生命周期是「系统 / 过程」，用居中通知而不是气泡；它是关键节点，不折。
  const base = { id: `event:${String(event.seq)}`, priority: 'high' as const, time: event.time };
  // 不能用 map(executorLabel)：回调的第二个参数是 index，会被误当成 t/executor 重载。
  const executors = view.executors.map((entry) => executorLabel(entry));
  const meta = executors.length === 0 ? [] : [executors.join(' · ')];
  switch (event.type) {
    case 'session/created': return {
      ...base, kind: 'system', title: '创建执行会话', event: '状态',
      body: `${view.executors.length} 个执行器 · ${view.accounts.length} 个账户`,
      ...(meta.length === 0 ? {} : { meta }),
    };
    case 'session/running': return {
      ...base, kind: 'system', title: '执行会话开始运行', event: '状态', tone: 'ok',
      body: '时钟开始推进，执行器已就绪。', ...(meta.length === 0 ? {} : { meta }),
    };
    case 'session/paused': return {
      ...base, kind: 'system', title: '执行会话已暂停', event: '状态', tone: 'warn',
      body: '新动作会等待恢复后再处理。',
    };
    case 'session/stopped': return {
      ...base, kind: 'system', title: '执行会话已停止', event: '状态', tone: 'muted',
      ...(reasonText(data['reason']) === '' ? {} : { body: reasonText(data['reason']) }),
    };
    case 'session/interrupted': return { ...base, kind: 'system', title: '执行会话中断', event: '状态', tone: 'bad', body: '连接或执行器意外中断，可从轨迹核对最后一步。' };
    case 'session/failed': return { ...base, kind: 'system', title: '执行会话失败', event: '状态', tone: 'bad', body: '错误已经写入会话日志，可在轨迹里查看完整原因。' };
    default: return { ...base, kind: 'system', title: '会话状态更新', event: '状态', priority: 'low' };
  }
}

function orderRow(event: ActivityEventView, view: ExecutorSessionView, data: Record<string, unknown>): ChatRow {
  const base = { id: `event:${String(event.seq)}`, priority: 'high' as const, time: event.time };
  const status = event.type.slice('order/'.length);
  const executorId = text(data['executorId']);
  const instrument = text(data['instrument']);
  const qty = scalar(data['qty']);
  const price = scalar(data['price']);
  const filled = scalar(data['filledQty']);
  const filledNumber = Number(filled);
  const qtyNumber = Number(qty);
  const pct = Number.isFinite(filledNumber) && Number.isFinite(qtyNumber) && qtyNumber > 0
    ? Math.max(0, Math.min(100, (filledNumber / qtyNumber) * 100))
    : undefined;
  return {
    ...base,
    kind: 'venue',
    title: orderTitle(status, instrument),
    event: '订单',
    status: { label: orderStatusLabel(status), tone: orderTone(status) },
    meta: metaOf([
      ...(executorId === '' ? [] : [executorOf(view, executorId)]),
      ...(text(data['clientOrderId']) === '' ? [] : [text(data['clientOrderId'])]),
    ]),
    fields: compact([
      field('方向', sideText(data['side']), sideTone(data['side'])),
      field('数量', qty),
      field('价格', price),
      ...(filled === '' ? [] : [field('已成交', filled)]),
    ]),
    ...(pct === undefined ? {} : { fill: { text: `${filled} / ${qty}`, pct, ...(price === '' ? {} : { value: `@ ${price}` }) } }),
  };
}

function fillRow(event: ActivityEventView, view: ExecutorSessionView, data: Record<string, unknown>): ChatRow {
  const qty = scalar(data['qty']);
  const price = scalar(data['price']);
  const fee = scalar(data['fee']);
  const instrument = text(data['instrument']);
  const executorId = text(data['executorId']);
  return {
    id: `event:${String(event.seq)}`, priority: 'high', time: event.time, kind: 'venue',
    title: instrument === '' ? '成交回报' : `${instrument} 成交`,
    event: '成交', status: { label: '已成交', tone: 'ok' },
    meta: metaOf([
      ...(executorId === '' ? [] : [executorOf(view, executorId)]),
      fillSourceLabel(text(data['source']) || 'session'),
    ]),
    fields: compact([field('方向', sideText(data['side']), sideTone(data['side'])), field('数量', qty), field('价格', price), field('手续费', fee)]),
    fill: { text: `${qty} @ ${price}`, pct: 100, ...(fee === '' ? {} : { value: `手续费 ${fee}` }) },
  };
}

function activityRow(event: ActivityEventView, view: ExecutorSessionView, results: ReadonlyMap<string, string>): ChatRow | undefined {
  const data = objectOf(event.data) ?? {};
  const base = { id: `event:${String(event.seq)}`, priority: 'normal' as const, time: event.time };
  if (event.type === 'title/title') return undefined;
  if (event.type.startsWith('session/')) return sessionRow(event, view, data);
  if (event.type.startsWith('order/')) return orderRow(event, view, data);
  if (event.type === 'fill/fill') return fillRow(event, view, data);

  switch (event.type) {
    case 'clock/started': return {
      ...base, priority: 'low', kind: 'system', title: '时钟已启动', event: '调度', tone: 'ok',
      ...(text(objectOf(data['schedule'])?.['kind']) === '' ? {} : { body: `调度：${text(objectOf(data['schedule'])?.['kind'])}` }),
    };
    case 'clock/tick': return {
      ...base, priority: 'low', kind: 'system', title: `时钟推进到第 ${scalar(data['barCount']) || '—'} 根 bar`, event: '调度', tone: 'info',
      body: `合并 ${scalar(data['coalescedCount']) || '0'} 次请求`,
    };
    case 'clock/coalesced': return {
      ...base, priority: 'low', kind: 'system', title: '时钟合并了一次请求', event: '调度', tone: 'info',
      body: `${scalar(data['pendingCount']) || '—'} 个等待`,
    };
    case 'clock/stopped': return {
      ...base, priority: 'low', kind: 'system', title: '时钟已停止', event: '调度', tone: 'muted',
      ...(reasonText(data['reason']) === '' ? {} : { body: reasonText(data['reason']) }),
    };
    case 'turn/start': return {
      ...base, priority: 'high', kind: 'turn', title: `第 ${scalar(data['turn']) || '—'} 轮`, event: '轮次',
      meta: metaOf([
        new Date(event.time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }),
        text(data['cause']) === 'bar' ? 'bar 触发' : text(data['cause']) === 'schedule' ? '按时钟推进' : '',
        scalar(data['barCount']) === '' ? '' : `${scalar(data['barCount'])} 根 bar`,
      ]),
    };
    case 'turn/end': return {
      ...base, priority: 'high', kind: 'turn', title: `第 ${scalar(data['turn']) || '—'} 轮结束`, event: '轮次',
      meta: metaOf([
        new Date(event.time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }),
        reasonText(data['reason']),
      ]),
    };
    case 'step/start': return {
      ...base, priority: 'low', kind: 'agent', title: `Agent 开始第 ${scalar(data['step']) || '—'} 步`, event: '步骤',
      ...(scalar(data['turn']) === '' ? {} : { meta: [`第 ${scalar(data['turn'])} 轮`] }),
    };
    case 'step/end': return {
      ...base, priority: text(data['status']) === 'error' ? 'high' : 'low', kind: 'agent', title: `Agent 第 ${scalar(data['step']) || '—'} 步${text(data['status']) === 'error' ? '中断' : '完成'}`, event: '步骤',
      status: text(data['status']) === 'error' ? { label: '出错', tone: 'bad' } : { label: '完成', tone: 'ok' },
      ...(text(data['status']) === 'error' ? { body: '这一步出错了，后续动作没有继续。' } : {}),
    };
    case 'action/call': {
      const target = objectOf(data['target']);
      const actor = text(data['actor']);
      const name = text(data['name']);
      const executorId = text(target?.['executorId']) || text(data['executorId']);
      const executor = executorId === '' ? '' : executorOf(view, executorId);
      const admission = text(data['admission']);
      const resultStatus = results.get(text(data['actionId']));
      const result = resultStatus === undefined ? undefined : {
        label: ACTION_RESULT_LABEL[resultStatus] ?? '已处理',
        tone: resultStatus === 'rejected' ? 'bad' as const : resultStatus === 'accepted' ? 'ok' as const : 'warn' as const,
      };
      return {
        ...base,
        priority: 'high',
        kind: actor === 'human' ? 'user' : 'agent',
        title: actor === 'human' ? actionName(name) : `${actorText(actor)} ${actionName(name)}`,
        event: '动作',
        ...(result === undefined ? {} : { status: result }),
        meta: metaOf([
          ...(executor === '' ? [] : [executor]),
          ...(admission === '' ? [] : [`准入 ${admissionText(admission)}`]),
          ...(text(data['actionId']) === '' ? [] : [text(data['actionId'])]),
        ]),
        ...(text(data['rationale']) === '' ? {} : { body: text(data['rationale']) }),
        fields: actionFields(objectOf(data['args']) ?? {}),
        actionId: text(data['actionId']),
      };
    }
    // 动作结果并回 action/call 的状态,不再单独占一张“动作已受理”卡片。
    case 'action/result': return undefined;
    case 'risk/assess': {
      const verdict = text(data['verdict']);
      const reason = text(data['reason']);
      return {
        ...base, priority: verdict === 'deny' || verdict === 'reject' || verdict === 'block' || verdict === 'warn' ? 'high' : 'low', kind: 'system', title: `风控${VERDICT_LABEL[verdict] ?? '已评估'}`, event: '风控',
        tone: verdict === 'deny' || verdict === 'reject' || verdict === 'block' ? 'bad' : verdict === 'warn' ? 'warn' : 'ok',
        ...(reason === '' ? {} : { body: reason }),
      };
    }
    case 'venue/call': {
      const executorId = text(data['executorId']);
      const executor = executorId === '' ? '执行器' : executorOf(view, executorId);
      const requestId = text(data['requestId']);
      return {
        ...base, priority: 'low', kind: 'venue', title: `向 ${executor} 发出请求`, event: '交易所',
        status: { label: '等待回报', tone: 'info' },
        meta: metaOf([...(requestId === '' ? [] : [`请求 ${requestId}`]), ...(text(data['method']) === '' ? [] : [text(data['method'])])]),
      };
    }
    case 'venue/result': {
      const executorId = text(data['executorId']);
      const status = text(data['status']);
      const latency = scalar(data['latencyMs']);
      return {
        ...base, priority: 'low', kind: 'venue', title: `${executorId === '' ? '执行器' : executorOf(view, executorId)} 已返回`, event: '交易所',
        status: status === 'error' ? { label: '失败', tone: 'bad' } : { label: '已返回', tone: 'ok' },
        ...(latency === '' ? {} : { body: `${latency} ms` }),
      };
    }
    case 'venue/error': return {
      ...base, priority: 'high', kind: 'venue', title: '交易所返回错误', event: '交易所',
      status: { label: '失败', tone: 'bad' },
      body: '请求被拒绝或超时，详情已经记录到轨迹。',
    };
    case 'account/snapshot': {
      const equity = scalar(data['equity']);
      const currency = text(data['currency']);
      return {
        ...base, priority: 'normal', kind: 'system', title: '账户余额更新', event: '余额', tone: 'info',
        ...(equity === '' ? {} : { body: `${currency} ${equity}` }),
      };
    }
    case 'position/snapshot': {
      const instrument = text(data['instrument']);
      const qty = scalar(data['qty']);
      const avg = scalar(data['avg']);
      return {
        ...base, priority: 'normal', kind: 'system', title: '持仓更新', event: '变化', tone: 'info',
        ...(instrument === '' ? {} : { body: [instrument, qty, avg === '' ? '' : `均价 ${avg}`].filter((part) => part !== '').join(' · ') }),
      };
    }
    case 'error/error': return {
      ...base, priority: 'high', kind: 'system', title: '执行出错', event: '错误', tone: 'bad',
      body: '错误已经写入会话日志，可在轨迹里查看完整原因。',
    };
    default: {
      // 审批卡由 view.approvals 投影,不再为 approval/* 事件重复画一条通知。
      if (event.type.startsWith('approval/')) return undefined;
      if (event.type.startsWith('reconcile/')) {
        const status = event.type.slice('reconcile/'.length);
        const diff = Array.isArray(data['diff']) ? data['diff'] : [];
        const first = objectOf(diff[0]);
        const executorId = text(data['executorId']);
        return {
          ...base, priority: 'high', kind: 'reconcile',
          title: status === 'resolved' ? '对账已解决' : status === 'failed' ? '对账失败' : status === 'assigned' ? '已指派对账' : '发现对账差异',
          event: '差异',
          tone: status === 'failed' ? 'bad' : status === 'resolved' ? 'ok' : 'warn',
          ...(first === undefined ? {} : { body: `本地 ${text(first['local'])} / 交易所 ${text(first['external'])}` }),
          meta: executorId === '' ? [] : [executorOf(view, executorId)],
          fields: compact([
            field('来源', data['source'] === undefined ? undefined : fillSourceLabel(text(data['source']))),
            diff.length === 0 ? undefined : field('差异', `${diff.length} 处`),
            field('处理人', data['resolvedBy']),
          ]),
        };
      }
      if (event.type.startsWith('stream/')) return {
        ...base, priority: event.type.includes('disconnected') ? 'high' : 'low', kind: 'system', title: event.type.includes('disconnected') ? '实时连接断开' : '实时连接恢复', event: '连接',
        tone: event.type.includes('disconnected') ? 'warn' : 'ok',
      };
      return { ...base, priority: 'low', kind: 'system', title: '会话事件', event: '状态' };
    }
  }
}

function approvalRow(approval: ApprovalView, view: ExecutorSessionView): ChatRow {
  const executorId = approval.target.kind === 'executor' ? approval.target.executorId : '';
  const decided = approval.outcome === 'approved' || approval.outcome === 'rejected' || approval.outcome === 'timeout';
  return {
    id: `approval:${approval.actionId}`,
    priority: 'high',
    kind: 'approval',
    time: approval.deadline ?? 0,
    title: approval.order === undefined ? '审批请求' : approval.order,
    body: approval.reason,
    actionId: approval.actionId,
    status: decided
      ? { label: approval.outcome === 'approved' ? '已批准' : approval.outcome === 'timeout' ? '已超时' : '已拒绝', tone: approval.outcome === 'approved' ? 'ok' : approval.outcome === 'timeout' ? 'warn' : 'bad' }
      : { label: '待审批', tone: 'warn' },
    meta: metaOf([
      ...(executorId === '' ? [] : [executorOf(view, executorId)]),
      `策略 ${policyText(approval.policy)}`,
    ]),
    fields: compact([field('名义', approval.notional)]),
  };
}

export function buildChatRows(view: ExecutorSessionView, accountOrTranslate: readonly string[] | Translate = []): readonly ChatRow[] {
  const selectedAccountIds = Array.isArray(accountOrTranslate) ? accountOrTranslate : [];
  const keep = (event: ActivityEventView): boolean => {
    if (selectedAccountIds.length === 0) return true;
    const data = objectOf(event.data) ?? {};
    const target = objectOf(data['target']);
    const accountId = text(data['accountId']) || text(data['account']) || text(target?.['accountId']);
    return accountId === '' || selectedAccountIds.includes(accountId);
  };
  const approvals = new Map<string, ChatRow>();
  for (const approval of view.approvals) approvals.set(approval.actionId, approvalRow(approval, view));
  /** 同一个 actionId 只留审批线程，不再重复画一条动作气泡。 */
  const approvalIds = new Set(approvals.keys());
  if ((view.activity ?? []).length > 0) {
    const results = new Map<string, string>();
    for (const event of view.activity) {
      if (event.type !== 'action/result') continue;
      const data = objectOf(event.data) ?? {};
      const actionId = text(data['actionId']);
      if (actionId !== '' && text(data['status']) !== '') results.set(actionId, text(data['status']));
    }
    const rows = (view.activity ?? []).filter(keep)
      .map((event) => activityRow(event, view, results))
      .filter((row): row is ChatRow => row !== undefined && (row.actionId === undefined || !approvalIds.has(row.actionId)));
    // 审批是独立事实:即使同一个 actionId 已经有动作气泡,也要画出审批线程。
    rows.push(...approvals.values());
    return rows.sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
  }
  const rows: ChatRow[] = [];
  const statusText = view.status === 'running' ? '执行会话运行中' : view.status === 'stopped' ? '执行会话已停止' : view.status === 'paused' ? '执行会话已暂停' : view.status === 'interrupted' ? '执行会话已中断' : view.status === 'failed' ? '执行会话失败' : '执行会话已创建';
  const clockText = view.clock.scheduleKind === null
    ? '时钟尚未启动'
    : `每 ${view.clock.scheduleKind === 'every' ? '60 秒' : view.clock.scheduleKind} 一个 tick${view.clock.lastTickAt === null ? '' : ` · 最近 tick ${new Date(view.clock.lastTickAt).toLocaleTimeString('zh-CN', { hour12: false })}`}`;
  rows.push({
    id: 'session-status', priority: 'high', kind: 'system', time: view.clock.lastTickAt ?? 0, title: statusText, event: '状态',
    body: `${view.executors.map((entry) => executorLabel(entry)).join(' · ') || '未连接执行器'} · ${clockText}`,
  });
  const keepAccount = (accountId: string): boolean => selectedAccountIds.length === 0
    || accountId === ''
    || selectedAccountIds.includes(accountId);
  for (const item of view.inbox) {
    if (approvalIds.has(item.actionId)) continue;
    const executorId = item.executorId ?? (item.target.kind === 'executor' ? item.target.executorId : '');
    const accountId = item.accountId ?? (item.target.kind === 'executor' ? item.target.accountId : '');
    if (!keepAccount(accountId)) continue;
    rows.push({
      id: `inbox:${item.actionId}`,
      priority: 'high',
      kind: item.actor === 'human' ? 'user' : 'agent',
      time: item.time,
      title: item.actor === 'human' ? actionName(item.name) : `${actorText(item.actor)} ${actionName(item.name)}`,
      event: '动作',
      status: item.status === 'settled'
        ? { label: item.result === 'rejected' ? '已拒绝' : '已处理', tone: item.result === 'rejected' ? 'bad' : 'ok' }
        : { label: '等待处理', tone: 'warn' },
      meta: metaOf([
        ...(executorId === '' ? [] : [executorOf(view, executorId)]),
        `准入 ${admissionText(item.admission)}`,
        item.actionId,
      ]),
      ...(item.rationale === undefined ? {} : { body: item.rationale }),
      actionId: item.actionId,
    });
  }
  for (const fill of view.fills) {
    if (!keepAccount(fill.accountId)) continue;
    rows.push({
      id: `fill:${fill.fillId}`,
      priority: 'high',
      kind: 'venue',
      time: fill.time ?? 0,
      title: fill.instrument === undefined ? '成交回报' : `${fill.instrument} 成交`,
      event: '成交',
      status: { label: '已成交', tone: 'ok' },
      meta: [executorOf(view, fill.executorId), fillSourceLabel(fill.source)],
      fields: compact([field('方向', sideText(fill.side), sideTone(fill.side)), field('数量', fill.qty), field('价格', fill.price), field('手续费', fill.fee)]),
      fill: { text: `${fill.qty} @ ${fill.price}`, pct: 100, ...(fill.fee === undefined ? {} : { value: `手续费 ${fill.fee}` }) },
    });
  }
  rows.push(...approvals.values());
  for (const row of view.reconcile) {
    rows.push({
      id: `reconcile:${row.seq ?? row.executorId}`, priority: 'high', kind: 'reconcile', time: row.seq ?? 0,
      title: `对账${row.status === 'resolved' ? '已解决' : row.status === 'failed' ? '失败' : '进行中'}`,
      event: '差异', tone: row.status === 'failed' ? 'bad' : row.status === 'resolved' ? 'ok' : 'warn',
      ...(row.diff.length === 0 ? {} : { body: `${row.diff.length} 处差异` }),
    });
  }
  return rows.sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
}

export interface ChatViewProps {
  readonly view: ExecutorSessionView;
  readonly mode: ChatMode;
  onMode(mode: ChatMode): void;
  readonly pageSize?: number;
  readonly selectedAccountIds?: readonly string[];
}

function whoLabel(kind: ChatRow['kind']): string {
  if (kind === 'user') return '我';
  if (kind === 'agent') return 'Agent';
  if (kind === 'venue') return '交易所';
  if (kind === 'session') return '会话';
  if (kind === 'approval') return '审批';
  if (kind === 'reconcile') return '对账';
  return '';
}

function ChatFields({ fields }: { readonly fields: readonly ChatField[] }): ReactElement {
  return (
    <dl className="dsh-invest-executor-session-chat-fields" data-chat-fields>
      {fields.map((entry) => (
        <div key={`${entry.label}:${entry.value}`} className="dsh-invest-executor-session-chat-field" data-chat-field>
          <dt>{entry.label}</dt>
          <dd {...(entry.tone === undefined ? {} : { 'data-tone': entry.tone })}>{entry.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ChatFillLine({ fill }: { readonly fill: ChatFill }): ReactElement {
  return (
    <div className="dsh-invest-executor-session-chat-fill" data-chat-fill>
      <span className="dsh-invest-executor-session-chat-fill-bar" aria-hidden="true">
        <i style={{ width: `${Math.max(0, Math.min(100, fill.pct))}%` }} />
      </span>
      <span>{fill.text}</span>
      {fill.value === undefined ? null : <span className="dsh-invest-executor-session-chat-fill-value">{fill.value}</span>}
    </div>
  );
}

function isBubbleRow(row: ChatRow): boolean {
  return row.kind === 'user' || row.kind === 'agent' || row.kind === 'venue' || row.kind === 'reconcile' || row.kind === 'approval';
}

/**
 * 折叠判据照设计稿：平衡只折低优先级和普通系统过程；精简除 high 外全折。
 * turn 与审批线程是导航/审计锚点，任何模式都不折。
 */
function shouldFold(row: ChatRow, mode: ChatMode): boolean {
  if (row.kind === 'turn' || row.kind === 'approval') return false;
  if (mode === 'detailed') return false;
  if (mode === 'compact') return row.priority !== 'high';
  if (row.priority === 'low') return true;
  return !isBubbleRow(row) && row.priority === 'normal';
}

type ChatRowGroup =
  | { readonly kind: 'row'; readonly row: ChatRow }
  | { readonly kind: 'fold'; readonly key: string; readonly rows: readonly ChatRow[] };

function groupRows(rows: readonly ChatRow[], mode: ChatMode): readonly ChatRowGroup[] {
  if (mode === 'detailed') return rows.map((row) => ({ kind: 'row', row }));
  const groups: ChatRowGroup[] = [];
  let pending: ChatRow[] = [];
  const flush = (): void => {
    if (pending.length === 0) return;
    groups.push({ kind: 'fold', key: `fold:${pending[0]!.id}`, rows: pending });
    pending = [];
  };
  for (const row of rows) {
    if (shouldFold(row, mode)) pending.push(row);
    else {
      flush();
      groups.push({ kind: 'row', row });
    }
  }
  flush();
  return groups;
}

export function ChatView({ view, mode, pageSize = 8, selectedAccountIds = [] }: ChatViewProps): ReactElement {
  const rows = buildChatRows(view, selectedAccountIds);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const scroll = useRef<HTMLElement>(null);
  /** 用户停在底部时跟新;翻历史时不要把他拽回去。 */
  const stickToBottom = useRef(true);
  /** 加载更早时记住 (scrollHeight, scrollTop)，渲染后把锚点放回同一处。 */
  const pendingAnchor = useRef<{ readonly height: number; readonly top: number } | null>(null);
  /** 程序性滚动（贴底 / 恢复锚点）落地前不触发「到顶加载」。 */
  const skipScrollUntil = useRef(0);
  const accountKey = selectedAccountIds.join('\u0000');
  useEffect(() => {
    pendingAnchor.current = null;
    setVisibleCount(pageSize);
    stickToBottom.current = true;
  }, [mode, pageSize, accountKey]);
  const visible = rows.slice(-visibleCount);
  const lastVisibleId = visible.at(-1)?.id;
  const loadEarlier = (): void => {
    const node = scroll.current;
    if (node !== null) pendingAnchor.current = { height: node.scrollHeight, top: node.scrollTop };
    setVisibleCount((count) => Math.min(rows.length, count + pageSize));
  };
  useIsomorphicLayoutEffect(() => {
    const node = scroll.current;
    const anchor = pendingAnchor.current;
    if (node === null || anchor === null) return;
    pendingAnchor.current = null;
    skipScrollUntil.current = Date.now() + 80;
    node.scrollTop = node.scrollHeight - anchor.height + anchor.top;
  }, [visibleCount]);
  useEffect(() => {
    const node = scroll.current;
    if (node !== null && stickToBottom.current) {
      skipScrollUntil.current = Date.now() + 80;
      node.scrollTop = node.scrollHeight;
    }
  }, [lastVisibleId, visibleCount, mode, accountKey]);
  const approvalOf = (actionId: string | undefined): ApprovalView | undefined => actionId === undefined
    ? undefined
    : view.approvals.find((approval) => approval.actionId === actionId);
  const timeOf = (time: number): string => new Date(time).toLocaleTimeString('zh-CN', { hour12: false });

  /** 系统通知：详细显示正文；平衡只给关键/错误；精简只留一行状态。 */
  const renderNotice = (row: ChatRow): ReactElement => {
    const showDetail = mode === 'detailed' || (mode === 'balanced' && (row.tone === 'bad' || row.priority === 'high'));
    const meta = mode === 'detailed' && row.meta !== undefined && row.meta.length > 0 ? row.meta.join(' · ') : undefined;
    return (
      <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-kind="system" data-align="start" data-density={mode} data-tone={row.tone ?? 'muted'}>
        <div className="dsh-invest-executor-session-chat-notice" data-chat-notice data-tone={row.tone ?? 'muted'}>
          <span className="dsh-invest-executor-session-chat-notice-dot" aria-hidden="true" />
          <span className="dsh-invest-executor-session-chat-notice-text" data-chat-title>{row.title}</span>
          {showDetail && row.body !== undefined ? <span className="dsh-invest-executor-session-chat-notice-detail">{row.body}</span> : null}
          {meta === undefined ? null : <span className="dsh-invest-executor-session-chat-notice-detail">{meta}</span>}
          <time className="dsh-invest-executor-session-chat-notice-time">{timeOf(row.time)}</time>
        </div>
      </div>
    );
  };

  /**
   * 审批只画一条线程：head/状态/订单/超时/决定都在 ApprovalThread 里，
   * 外层不再复制 title/status/notional（旧实现会同时出现两套）。
   */
  const renderApproval = (row: ChatRow, approval: ApprovalView): ReactElement => (
    <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-kind="approval" data-align="start" data-density={mode}>
      <div className="dsh-invest-executor-session-chat-aside">
        <span className="dsh-invest-executor-session-chat-who">审批</span>
        <span className="dsh-invest-executor-session-chat-time" data-chat-time>{timeOf(row.time)}</span>
      </div>
      <div className="dsh-invest-executor-session-chat-bubble" data-tone={row.tone ?? 'warn'}>
        <ApprovalThread view={approval} density={mode} />
      </div>
    </div>
  );

  const renderRow = (row: ChatRow): ReactElement => {
    if (row.kind === 'turn') {
      return (
        <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-kind="turn" data-align="center" data-density={mode}>
          <div className="dsh-invest-executor-session-chat-turn" data-chat-turn>
            <span>{row.title}</span>
            {row.meta === undefined ? null : <small>{row.meta.join(' · ')}</small>}
          </div>
        </div>
      );
    }
    if (row.kind === 'system') return renderNotice(row);
    const approval = approvalOf(row.actionId);
    if (row.kind === 'approval' && approval !== undefined) return renderApproval(row, approval);

    const user = row.kind === 'user';
    /*
     * 信息量按模式分层：详细给全量元信息与字段；平衡只留前两个关键 kv，
     * 且不给 dashboard 式的 meta；精简只留标题/正文与一个状态点。
     */
    const fields = row.fields === undefined || mode === 'compact'
      ? []
      : mode === 'detailed'
        ? row.fields
        : user ? [] : row.fields.slice(0, 2);
    const meta = mode === 'detailed' && row.meta !== undefined && row.meta.length > 0 ? row.meta.join(' · ') : undefined;
    /*
     * 用户行的标题/状态在左侧 aside；没有正文、字段、成交进度或详细 meta 时
     * 不再画一个空气泡（截图里会只剩一个圆角空壳）。
     */
    const hasBubble = !user || row.body !== undefined || fields.length > 0 || row.fill !== undefined || meta !== undefined;
    return (
      <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-kind={row.kind} data-align={user ? 'end' : 'start'} data-density={mode}>
        <div className="dsh-invest-executor-session-chat-aside">
          {user ? (
            <span className="dsh-invest-executor-session-chat-user-title" data-chat-title>{row.title}</span>
          ) : <span className="dsh-invest-executor-session-chat-who">{whoLabel(row.kind)}</span>}
          <span className="dsh-invest-executor-session-chat-time" data-chat-time>{timeOf(row.time)}</span>
          {row.status === undefined ? null : mode === 'compact' ? (
            <span className="dsh-invest-executor-session-chat-status-dot" data-chat-status data-tone={row.status.tone} title={row.status.label} aria-label={row.status.label} />
          ) : (
            <span className="dsh-invest-executor-session-chat-status" data-chat-status data-tone={row.status.tone}>{row.status.label}</span>
          )}
          {user || row.event === undefined ? null : <span className="dsh-invest-executor-session-chat-event">{row.event}</span>}
          {mode === 'detailed' ? <span className="dsh-invest-executor-session-chat-id">{row.id}</span> : null}
        </div>
        {hasBubble ? (
        <div className="dsh-invest-executor-session-chat-bubble" data-tone={row.tone ?? 'muted'}>
          {meta === undefined ? null : <div className="dsh-invest-executor-session-chat-meta" data-chat-meta>{meta}</div>}
          {user ? null : (
            <div className="dsh-invest-executor-session-chat-head">
              <span className="dsh-invest-executor-session-chat-title" data-chat-title>{row.title}</span>
            </div>
          )}
          {row.body === undefined ? null : (
            <div className="dsh-invest-executor-session-chat-body" data-chat-body>{row.body}</div>
          )}
          {fields.length === 0 ? null : <ChatFields fields={fields} />}
          {row.fill === undefined || mode === 'compact' ? null : <ChatFillLine fill={row.fill} />}
        </div>
        ) : null}
      </div>
    );
  };
  const groups = groupRows(visible, mode);
  return (
    <section
      ref={scroll}
      className="dsh-invest-executor-session-pane dsh-invest-executor-session-chat"
      data-chat
      data-mode={mode}
      onScroll={() => {
        const node = scroll.current;
        if (node === null) return;
        if (Date.now() < skipScrollUntil.current) return;
        stickToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
        if (node.scrollTop < 32 && visibleCount < rows.length) loadEarlier();
      }}
    >
      {visibleCount < rows.length ? (
        <button className="dsh-invest-executor-session-load-earlier" type="button" data-load-earlier onClick={loadEarlier}>
          <span className="dsh-invest-executor-session-load-dot" aria-hidden="true" />
          加载更早
        </button>
      ) : null}
      <div className="dsh-invest-executor-session-chat-rows">
        {groups.map((group) => group.kind === 'fold' ? (
          <details key={group.key} className="dsh-invest-executor-session-chat-fold" data-chat-fold>
            <summary>
              <span className="dsh-invest-executor-session-chat-fold-chevron" aria-hidden="true">›</span>
              已折叠 {group.rows.length} 条过程
            </summary>
            <div className="dsh-invest-executor-session-chat-fold-body">{group.rows.map(renderRow)}</div>
          </details>
        ) : renderRow(group.row))}
      </div>
    </section>
  );
}
