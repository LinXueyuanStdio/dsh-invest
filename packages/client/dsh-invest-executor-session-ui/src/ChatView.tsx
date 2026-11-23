import { actionLabel, ApprovalThread, humanizeOrder } from 'dsh-invest-executor-action-ui';
import type { ActivityEventView, ApprovalView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { dateLocale, LOCAL_TRANSLATE, type Translate } from './i18n.ts';
import { executorOrderCard } from './executor-order-card.tsx';
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';

/** SSR（测试里的 renderToStaticMarkup）没有 layout 阶段；退回 useEffect 避免警告。 */
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
import { executorLabel, executorName, fillSourceLabel, orderStatusLabel } from './labels.ts';
import type { ChatMode } from './state.ts';
import { captureChatAnchor, HISTORY_SAMPLE_MS, restoreChatAnchor, shouldPrefetchHistory, type ChatAnchor } from './chat-history-scroll.ts';
import { readChatScrollPosition, saveChatScrollPosition } from './chat-scroll-memory.ts';
import { nextTurnNavIndex, turnNavWindow } from './turn-navigator.ts';
import { buildTurnFolds, foldCategoryOfKind, isGroupOpen, isTurnOpen, reduceFoldState, stableGroupKeys, type ChatFoldCategory, type ChatTurnFold, type ChatProcessGroup, type FoldState } from './chat-fold.ts';
import type { ExecutorConversationSnapshot, ExecutorNodeStore } from './conversation-core/index.ts';
import { NodeSeat } from './node-seat.tsx';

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
  /** 订单生命周期身份；同一 clientOrderId/orderId 的阶段合并成一张卡。 */
  readonly orderKey?: string;
  /** 合并后的订单阶段标签（pending → submitted → filled），只在 detailed 展开。 */
  readonly stages?: readonly string[];
  /** 轮次身份；turn/start 与 turn/end 合并成一条分隔线。 */
  readonly turnKey?: string;
  /** 该轮次是否已经收到 turn/end。 */
  readonly turnClosed?: boolean;
  /** turn/end 的 reason；error/aborted/interrupted 不允许整轮折叠。 */
  readonly turnReason?: string;
  /** Tick boundary rendered as the Turn header (not the fold control). */
  readonly turnHeader?: boolean;
  readonly turnHeaderStatus?: string;
  /** 订单生命周期里的阶段类型：订单事件 / 成交事件。 */
  readonly orderKind?: 'order' | 'fill';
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
  human: 'executor.chat.actor.human',
  agent: 'executor.chat.actor.agent',
  loop: 'executor.chat.actor.loop',
  automation: 'executor.chat.actor.automation',
};
const ADMISSION_LABEL: Readonly<Record<string, string>> = {
  immediate: 'executor.chat.admission.immediate',
  'next-step': 'executor.chat.admission.nextStep',
  'next-turn': 'executor.chat.admission.nextTurn',
  inject: 'executor.chat.admission.inject',
};
const POLICY_LABEL: Readonly<Record<string, string>> = {
  'human-approval': 'executor.chat.policy.human',
  'full-access': 'executor.chat.policy.fullAccess',
  autonomous: 'executor.chat.policy.autonomous',
};
const REASON_LABEL: Readonly<Record<string, string>> = {
  completed: 'executor.chat.reason.completed', stopped: 'executor.chat.reason.stopped', error: 'executor.chat.reason.error',
  timeout: 'executor.chat.reason.timeout', abort: 'executor.chat.reason.abort', aborted: 'executor.chat.reason.abort',
  schedule: 'executor.chat.reason.schedule', manual: 'executor.chat.reason.manual', restart: 'executor.chat.reason.restart',
};
const VERDICT_LABEL: Readonly<Record<string, string>> = {
  allow: 'executor.chat.verdict.allow', pass: 'executor.chat.verdict.allow', approve: 'executor.chat.verdict.allow',
  warn: 'executor.chat.verdict.warn', deny: 'executor.chat.verdict.deny', reject: 'executor.chat.verdict.reject',
  block: 'executor.chat.verdict.block',
};
const ACTION_RESULT_LABEL: Readonly<Record<string, string>> = {
  accepted: 'executor.chat.result.accepted', rejected: 'executor.chat.result.rejected',
  unknown: 'executor.chat.result.unknown', pending: 'executor.chat.result.pending',
};
const ORDER_STATUS_TONE: Readonly<Record<string, ChatTone>> = {
  filled: 'ok', partial: 'warn', ack: 'info', submitted: 'info', new: 'info',
  canceled: 'muted', cancelled: 'muted', rejected: 'bad', unknown: 'warn', expired: 'muted',
};

function reasonText(t: Translate, value: unknown): string {
  const raw = text(value);
  if (raw === '') return '';
  const key = REASON_LABEL[raw];
  return key === undefined ? t('executor.chat.reason.other') : t(key);
}
function actionName(t: Translate, name: string): string { return actionLabel(t, name); }
function actorText(t: Translate, actor: string): string {
  const key = ACTOR_LABEL[actor];
  return key === undefined ? t('executor.chat.actor.system') : t(key);
}
function admissionText(t: Translate, admission: string): string {
  const key = ADMISSION_LABEL[admission];
  return key === undefined ? t('executor.chat.admission.nextStep') : t(key);
}
function policyText(t: Translate, policy: string): string {
  const key = POLICY_LABEL[policy];
  return key === undefined ? t('executor.chat.policy.fallback') : t(key);
}
function sideText(t: Translate, side: unknown): string {
  if (side === 'buy') return t('executor.chat.side.buy');
  if (side === 'sell') return t('executor.chat.side.sell');
  return scalar(side);
}
function typeText(t: Translate, type: unknown): string {
  if (type === 'limit') return t('executor.chat.type.limit');
  if (type === 'market') return t('executor.chat.type.market');
  if (type === 'stop' || type === 'stop-market') return t('executor.chat.type.stop');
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
function executorOf(t: Translate, view: ExecutorSessionView, executorId: string): string {
  const executor = view.executors.find((entry) => entry.executorId === executorId);
  return executor === undefined ? (executorId === '' ? '' : executorId) : executorLabel(t, executor);
}
function orderTitle(t: Translate, status: string, instrument: string): string {
  const target = instrument === '' ? t('executor.chat.order.fallback') : instrument;
  if (status === 'filled') return t('executor.chat.order.filled', { target });
  if (status === 'partial') return t('executor.chat.order.partial', { target });
  if (status === 'canceled' || status === 'cancelled') return t('executor.chat.order.canceled', { target });
  if (status === 'rejected') return t('executor.chat.order.rejected', { target });
  if (status === 'unknown') return t('executor.chat.order.unknown', { target });
  return t('executor.chat.order.statusFallback', { target, status: orderStatusLabel(t, status) });
}
function orderTone(status: string): ChatTone { return ORDER_STATUS_TONE[status] ?? 'info'; }

function actionFields(t: Translate, args: Record<string, unknown>): readonly ChatField[] {
  return compact([
    field(t('executor.chat.field.instrument'), args['instrument']),
    field(t('executor.chat.field.side'), sideText(t, args['side']), sideTone(args['side'])),
    field(t('executor.chat.field.type'), typeText(t, args['type'])),
    field(t('executor.chat.field.qty'), args['qty']),
    field(t('executor.chat.field.price'), args['price'] ?? args['limitPrice']),
    field(t('executor.chat.field.takeProfit'), args['takeProfit']),
    field(t('executor.chat.field.stopLoss'), args['stopLoss']),
  ]);
}

function sessionRow(t: Translate, event: ActivityEventView, view: ExecutorSessionView, data: Record<string, unknown>): ChatRow {
  // 会话生命周期是「系统 / 过程」，用居中通知而不是气泡；它是关键节点，不折。
  const base = { id: `event:${String(event.seq)}`, priority: 'high' as const, time: event.time };
  // 不能用 map(executorLabel)：回调的第二个参数是 index，会被误当成 t/executor 重载。
  const executors = view.executors.map((entry) => executorLabel(t, entry));
  const meta = executors.length === 0 ? [] : [executors.join(' · ')];
  switch (event.type) {
    case 'session/created': return {
      ...base, kind: 'system', title: t('executor.chat.session.created'), event: t('executor.chat.event.status'),
      body: t('executor.chat.session.createdBody', { executors: view.executors.length, accounts: view.accounts.length }),
      ...(meta.length === 0 ? {} : { meta }),
    };
    case 'session/running': return {
      ...base, kind: 'system', title: t('executor.chat.session.running'), event: t('executor.chat.event.status'), tone: 'ok',
      body: t('executor.chat.session.runningBody'), ...(meta.length === 0 ? {} : { meta }),
    };
    case 'session/paused': return {
      ...base, kind: 'system', title: t('executor.chat.session.paused'), event: t('executor.chat.event.status'), tone: 'warn',
      body: t('executor.chat.session.pausedBody'),
    };
    case 'session/stopped': return {
      ...base, kind: 'system', title: t('executor.chat.session.stopped'), event: t('executor.chat.event.status'), tone: 'muted',
      ...(reasonText(t, data['reason']) === '' ? {} : { body: reasonText(t, data['reason']) }),
    };
    case 'session/interrupted': return { ...base, kind: 'system', title: t('executor.chat.session.interrupted'), event: t('executor.chat.event.status'), tone: 'bad', body: t('executor.chat.session.interruptedBody') };
    case 'session/failed': return { ...base, kind: 'system', title: t('executor.chat.session.failed'), event: t('executor.chat.event.status'), tone: 'bad', body: t('executor.chat.session.failedBody') };
    default: return { ...base, kind: 'system', title: t('executor.chat.session.updated'), event: t('executor.chat.event.status'), priority: 'low' };
  }
}

function orderRow(t: Translate, event: ActivityEventView, view: ExecutorSessionView, data: Record<string, unknown>): ChatRow {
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
  const orderKey = text(data['clientOrderId']) || text(data['orderId']);
  return {
    ...base,
    kind: 'venue',
    orderKind: 'order',
    ...(orderKey === '' ? {} : { orderKey }),
    ...(orderKey === '' ? {} : { stages: [orderStatusLabel(t, status)] }),
    title: orderTitle(t, status, instrument),
    event: t('executor.chat.event.order'),
    status: { label: orderStatusLabel(t, status), tone: orderTone(status) },
    meta: metaOf([
      ...(executorId === '' ? [] : [executorOf(t, view, executorId)]),
      ...(text(data['clientOrderId']) === '' ? [] : [text(data['clientOrderId'])]),
    ]),
    fields: compact([
      field(t('executor.chat.field.side'), sideText(t, data['side']), sideTone(data['side'])),
      field(t('executor.chat.field.qty'), qty),
      field(t('executor.chat.field.price'), price),
      ...(filled === '' ? [] : [field(t('executor.chat.field.filled'), filled)]),
    ]),
    ...(pct === undefined ? {} : { fill: { text: `${filled} / ${qty}`, pct, ...(price === '' ? {} : { value: `@ ${price}` }) } }),
  };
}

function fillRow(t: Translate, event: ActivityEventView, view: ExecutorSessionView, data: Record<string, unknown>): ChatRow {
  const qty = scalar(data['qty']);
  const price = scalar(data['price']);
  const fee = scalar(data['fee']);
  const instrument = text(data['instrument']);
  const executorId = text(data['executorId']);
  const orderKey = text(data['clientOrderId']) || text(data['orderId']);
  return {
    id: `event:${String(event.seq)}`, priority: 'high', time: event.time, kind: 'venue',
    orderKind: 'fill',
    ...(orderKey === '' ? {} : { orderKey, stages: [t('executor.chat.fill.status')] }),
    title: instrument === '' ? t('executor.chat.fill.title') : t('executor.chat.fill.titled', { instrument }),
    event: t('executor.chat.event.fill'), status: { label: t('executor.chat.fill.status'), tone: 'ok' },
    meta: metaOf([
      ...(executorId === '' ? [] : [executorOf(t, view, executorId)]),
      fillSourceLabel(t, text(data['source']) || 'session'),
    ]),
    fields: compact([
      field(t('executor.chat.field.side'), sideText(t, data['side']), sideTone(data['side'])),
      field(t('executor.chat.field.qty'), qty),
      field(t('executor.chat.field.price'), price),
      field(t('executor.chat.field.fee'), fee),
    ]),
    fill: { text: `${qty} @ ${price}`, pct: 100, ...(fee === '' ? {} : { value: t('executor.chat.fill.fee', { fee }) }) },
  };
}

function activityRow(t: Translate, event: ActivityEventView, view: ExecutorSessionView, results: ReadonlyMap<string, string>): ChatRow | undefined {
  const data = objectOf(event.data) ?? {};
  const base = { id: `event:${String(event.seq)}`, priority: 'normal' as const, time: event.time };
  if (event.type === 'title/title') return undefined;
  if (event.type.startsWith('session/')) return sessionRow(t, event, view, data);
  if (event.type.startsWith('order/')) return orderRow(t, event, view, data);
  if (event.type === 'fill/fill') return fillRow(t, event, view, data);

  switch (event.type) {
    case 'clock/started': return {
      ...base, priority: 'low', kind: 'system', title: t('executor.chat.clock.started'), event: t('executor.chat.event.schedule'), tone: 'ok',
      ...(text(objectOf(data['schedule'])?.['kind']) === '' ? {} : { body: t('executor.chat.clock.schedule', { kind: text(objectOf(data['schedule'])?.['kind']) }) }),
    };
    case 'clock/tick': return {
      ...base, priority: 'low', kind: 'system',
      title: t('executor.chat.clock.tick', { bars: scalar(data['barCount']) || t('executor.dash') }),
      event: t('executor.chat.event.schedule'), tone: 'info',
      body: t('executor.chat.clock.coalesced', { count: scalar(data['coalescedCount']) || '0' }),
    };
    case 'clock/coalesced': return {
      ...base, priority: 'low', kind: 'system', title: t('executor.chat.clock.coalescedTitle'), event: t('executor.chat.event.schedule'), tone: 'info',
      body: t('executor.chat.clock.pending', { count: scalar(data['pendingCount']) || t('executor.dash') }),
    };
    case 'clock/stopped': return {
      ...base, priority: 'low', kind: 'system', title: t('executor.chat.clock.stopped'), event: t('executor.chat.event.schedule'), tone: 'muted',
      ...(reasonText(t, data['reason']) === '' ? {} : { body: reasonText(t, data['reason']) }),
    };
    case 'turn/start': return {
      ...base, priority: 'high', kind: 'turn',
      ...(scalar(data['turn']) === '' ? {} : { turnKey: scalar(data['turn']) }),
      title: t('executor.chat.turn.start', { turn: scalar(data['turn']) || t('executor.dash') }),
      event: t('executor.chat.event.turn'),
      meta: metaOf([
        new Date(event.time).toLocaleTimeString(dateLocale(t), { hour: '2-digit', minute: '2-digit', hour12: false }),
        text(data['cause']) === 'bar' ? t('executor.chat.turn.causeBar') : text(data['cause']) === 'schedule' ? t('executor.chat.turn.causeSchedule') : '',
        scalar(data['barCount']) === '' ? '' : t('executor.chat.turn.bars', { count: scalar(data['barCount']) }),
      ]),
    };
    case 'turn/end': return {
      ...base, priority: 'high', kind: 'turn', turnClosed: true,
      ...(text(data['reason']) === '' ? {} : { turnReason: text(data['reason']) }),
      ...(scalar(data['turn']) === '' ? {} : { turnKey: scalar(data['turn']) }),
      title: t('executor.chat.turn.end', { turn: scalar(data['turn']) || t('executor.dash') }),
      event: t('executor.chat.event.turn'),
      meta: metaOf([
        new Date(event.time).toLocaleTimeString(dateLocale(t), { hour: '2-digit', minute: '2-digit', hour12: false }),
        reasonText(t, data['reason']),
      ]),
    };
    case 'step/start': return {
      ...base, priority: 'low', kind: 'agent',
      title: t('executor.chat.step.start', { step: scalar(data['step']) || t('executor.dash') }),
      event: t('executor.chat.event.step'),
      ...(scalar(data['turn']) === '' ? {} : { meta: [t('executor.chat.turn.start', { turn: scalar(data['turn']) })] }),
    };
    case 'step/end': return {
      ...base, priority: text(data['status']) === 'error' ? 'high' : 'low', kind: 'agent',
      title: text(data['status']) === 'error'
        ? t('executor.chat.step.endError', { step: scalar(data['step']) || t('executor.dash') })
        : t('executor.chat.step.endDone', { step: scalar(data['step']) || t('executor.dash') }),
      event: t('executor.chat.event.step'),
      status: text(data['status']) === 'error'
        ? { label: t('executor.chat.step.error'), tone: 'bad' }
        : { label: t('executor.chat.step.done'), tone: 'ok' },
      ...(text(data['status']) === 'error' ? { body: t('executor.chat.step.errorBody') } : {}),
    };
    case 'action/call': {
      const target = objectOf(data['target']);
      const actor = text(data['actor']);
      const name = text(data['name']);
      const executorId = text(target?.['executorId']) || text(data['executorId']);
      const executor = executorId === '' ? '' : executorOf(t, view, executorId);
      const admission = text(data['admission']);
      const resultStatus = results.get(text(data['actionId']));
      const result = resultStatus === undefined ? undefined : {
        label: ACTION_RESULT_LABEL[resultStatus] === undefined ? t('executor.chat.result.handled') : t(ACTION_RESULT_LABEL[resultStatus]!),
        tone: resultStatus === 'rejected' ? 'bad' as const : resultStatus === 'accepted' ? 'ok' as const : 'warn' as const,
      };
      return {
        ...base,
        priority: 'high',
        kind: actor === 'human' ? 'user' : 'agent',
        title: actor === 'human' ? actionName(t, name) : `${actorText(t, actor)} ${actionName(t, name)}`,
        event: t('executor.chat.event.action'),
        ...(result === undefined ? {} : { status: result }),
        meta: metaOf([
          ...(executor === '' ? [] : [executor]),
          ...(admission === '' ? [] : [t('executor.chat.admissionMeta', { value: admissionText(t, admission) })]),
          ...(text(data['actionId']) === '' ? [] : [text(data['actionId'])]),
        ]),
        ...(text(data['rationale']) === '' ? {} : { body: text(data['rationale']) }),
        fields: actionFields(t, objectOf(data['args']) ?? {}),
        actionId: text(data['actionId']),
      };
    }
    // 动作结果并回 action/call 的状态,不再单独占一张“动作已受理”卡片。
    case 'action/result': return undefined;
    case 'risk/assess': {
      const verdict = text(data['verdict']);
      const reason = text(data['reason']);
      const verdictKey = VERDICT_LABEL[verdict];
      return {
        ...base,
        priority: verdict === 'deny' || verdict === 'reject' || verdict === 'block' || verdict === 'warn' ? 'high' : 'low',
        kind: 'system',
        title: t('executor.chat.verdict.title', { verdict: verdictKey === undefined ? t('executor.chat.verdict.assessed') : t(verdictKey) }),
        event: t('executor.chat.event.risk'),
        tone: verdict === 'deny' || verdict === 'reject' || verdict === 'block' ? 'bad' : verdict === 'warn' ? 'warn' : 'ok',
        ...(reason === '' ? {} : { body: reason }),
      };
    }
    case 'venue/call': {
      const executorId = text(data['executorId']);
      const executor = executorId === '' ? t('executor.chat.venue.executorFallback') : executorOf(t, view, executorId);
      const requestId = text(data['requestId']);
      return {
        ...base, priority: 'low', kind: 'venue',
        title: t('executor.chat.venue.request', { executor }),
        event: t('executor.chat.event.venue'),
        status: { label: t('executor.chat.venue.waiting'), tone: 'info' },
        meta: metaOf([
          ...(requestId === '' ? [] : [t('executor.chat.venue.requestId', { id: requestId })]),
          ...(text(data['method']) === '' ? [] : [text(data['method'])]),
        ]),
      };
    }
    case 'venue/result': {
      const executorId = text(data['executorId']);
      const status = text(data['status']);
      const latency = scalar(data['latencyMs']);
      return {
        ...base, priority: 'low', kind: 'venue',
        title: t('executor.chat.venue.returned', { executor: executorId === '' ? t('executor.chat.venue.executorFallback') : executorOf(t, view, executorId) }),
        event: t('executor.chat.event.venue'),
        status: status === 'error'
          ? { label: t('executor.chat.venue.failed'), tone: 'bad' }
          : { label: t('executor.chat.venue.returnedShort'), tone: 'ok' },
        ...(latency === '' ? {} : { body: `${latency} ms` }),
      };
    }
    case 'venue/error': return {
      ...base, priority: 'high', kind: 'venue', title: t('executor.chat.venue.errorTitle'), event: t('executor.chat.event.venue'),
      status: { label: t('executor.chat.venue.failed'), tone: 'bad' },
      body: t('executor.chat.venue.errorBody'),
    };
    case 'account/snapshot': {
      const equity = scalar(data['equity']);
      const currency = text(data['currency']);
      return {
        ...base, priority: 'normal', kind: 'system', title: t('executor.chat.account.snapshot'), event: t('executor.chat.event.balance'), tone: 'info',
        ...(equity === '' ? {} : { body: `${currency} ${equity}` }),
      };
    }
    case 'position/snapshot': {
      const instrument = text(data['instrument']);
      const qty = scalar(data['qty']);
      const avg = scalar(data['avg']);
      return {
        ...base, priority: 'normal', kind: 'system', title: t('executor.chat.position.snapshot'), event: t('executor.chat.event.change'), tone: 'info',
        ...(instrument === '' ? {} : { body: [instrument, qty, avg === '' ? '' : t('executor.chat.position.avg', { avg })].filter((part) => part !== '').join(' · ') }),
      };
    }
    case 'error/error': return {
      ...base, priority: 'high', kind: 'system', title: t('executor.chat.error.title'), event: t('executor.chat.event.error'), tone: 'bad',
      body: t('executor.chat.session.failedBody'),
    };
    default: {
      // 审批卡由 view.approvals 投影,不再为 approval/* 事件重复画一条通知。
      if (event.type.startsWith('approval/')) return undefined;
      if (event.type.startsWith('reconcile/')) {
        const status = event.type.slice('reconcile/'.length);
        const diff = Array.isArray(data['diff']) ? data['diff'] : [];
        const first = objectOf(diff[0]);
        const executorId = text(data['executorId']);
        /*
         * `reconcile/started` 是每 5 分钟一次的例行对账，不是差异：画成
         * 「发现对账差异」会让一次没有差异的对账看起来像坏了。只有 drift
         * 才是差异，started 只是「对账进行中」。
         */
        return {
          ...base,
          priority: status === 'started' || status === 'finished' ? 'normal' : 'high',
          kind: 'reconcile',
          title: status === 'resolved' ? t('executor.chat.reconcile.resolved')
            : status === 'failed' ? t('executor.chat.reconcile.failed')
              : status === 'assigned' ? t('executor.chat.reconcile.assigned')
                : status === 'started' ? t('executor.chat.reconcile.progress')
                  : status === 'finished' ? t('executor.chat.reconcile.finished')
                    : t('executor.chat.reconcile.drift'),
          event: status === 'drift' ? t('executor.chat.event.diff') : t('executor.chat.event.reconcile'),
          tone: status === 'failed' ? 'bad' : status === 'resolved' ? 'ok' : status === 'finished' ? 'ok' : status === 'started' ? 'info' : 'warn',
          ...(first === undefined ? {} : { body: t('executor.chat.reconcile.body', { local: text(first['local']), external: text(first['external']) }) }),
          meta: executorId === '' ? [] : [executorOf(t, view, executorId)],
          fields: compact([
            field(t('executor.chat.field.source'), data['source'] === undefined ? undefined : fillSourceLabel(t, text(data['source']))),
            diff.length === 0 ? undefined : field(t('executor.chat.field.diff'), t('executor.chat.reconcile.count', { count: diff.length })),
            field(t('executor.chat.field.handler'), data['resolvedBy']),
          ]),
        };
      }
      if (event.type.startsWith('stream/')) return {
        ...base, priority: event.type.includes('disconnected') ? 'high' : 'low', kind: 'system',
        title: event.type.includes('disconnected') ? t('executor.chat.stream.disconnected') : t('executor.chat.stream.connected'),
        event: t('executor.chat.event.connection'),
        tone: event.type.includes('disconnected') ? 'warn' : 'ok',
      };
      return { ...base, priority: 'low', kind: 'system', title: t('executor.chat.event.sessionFallback'), event: t('executor.chat.event.status') };
    }
  }
}

function approvalRow(t: Translate, approval: ApprovalView, view: ExecutorSessionView): ChatRow {
  const executorId = approval.target.kind === 'executor' ? approval.target.executorId : '';
  const decided = approval.outcome === 'approved' || approval.outcome === 'rejected' || approval.outcome === 'timeout';
  return {
    id: `approval:${approval.actionId}`,
    priority: 'high',
    kind: 'approval',
    time: approval.deadline ?? 0,
    title: approval.order === undefined ? t('executor.chat.approval.request') : humanizeOrder(t, approval.order),
    body: approval.reason,
    actionId: approval.actionId,
    status: decided
      ? {
        label: approval.outcome === 'approved' ? t('executor.chat.approval.approved') : approval.outcome === 'timeout' ? t('executor.chat.approval.timeout') : t('executor.chat.approval.rejected'),
        tone: approval.outcome === 'approved' ? 'ok' : approval.outcome === 'timeout' ? 'warn' : 'bad',
      }
      : { label: t('executor.chat.approval.pending'), tone: 'warn' },
    meta: metaOf([
      ...(executorId === '' ? [] : [executorOf(t, view, executorId)]),
      t('executor.chat.policyMeta', { policy: policyText(t, approval.policy) }),
    ]),
    fields: compact([field(t('executor.chat.field.notional'), approval.notional)]),
  };
}

/**
 * 一张订单只留一张卡：把 pending/submitted/filled 等阶段按 clientOrderId
 * 合并，卡面用最新状态，detailed 再展开阶段轨迹。这对应 Tool 卡按 callId
 * 把 preparing/start/result 收在同一张卡里的做法，避免同一笔订单刷满列表。
 */
function mergeOrderRows(rows: readonly ChatRow[]): readonly ChatRow[] {
  const groups = new Map<string, ChatRow[]>();
  const rest: ChatRow[] = [];
  for (const row of rows) {
    if (row.orderKey === undefined) {
      rest.push(row);
      continue;
    }
    const group = groups.get(row.orderKey);
    if (group === undefined) groups.set(row.orderKey, [row]);
    else group.push(row);
  }
  for (const [key, group] of groups) {
    const ordered = [...group].sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
    const orderStages = ordered.filter((row) => row.orderKind !== 'fill');
    const fillStages = ordered.filter((row) => row.orderKind === 'fill');
    const base = (orderStages.length > 0 ? orderStages : fillStages)[orderStages.length > 0 ? orderStages.length - 1 : fillStages.length - 1]!;
    const latestFill = fillStages[fillStages.length - 1];
    const stages = [...new Set(ordered.map((row) => row.status?.label).filter((label): label is string => label !== undefined))];
    const fill = latestFill?.fill ?? [...ordered].reverse().find((row) => row.fill !== undefined)?.fill;
    rest.push({
      ...base,
      id: `order:${key}`,
      time: ordered[ordered.length - 1]!.time,
      ...(fill === undefined ? {} : { fill }),
      ...(stages.length === 0 ? {} : { stages }),
    });
  }
  return rest.sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
}

/**
 * 一轮只留一条分隔线：turn/start 的触发信息与 turn/end 的结果合成一行，
 * 而不是在列表里画「第 N 轮」「第 N 轮结束」两条。运行中的轮次仍保留 start。
 */
function mergeTurnRows(rows: readonly ChatRow[]): readonly ChatRow[] {
  const groups = new Map<string, ChatRow[]>();
  const rest: ChatRow[] = [];
  for (const row of rows) {
    if (row.turnKey === undefined) {
      rest.push(row);
      continue;
    }
    const group = groups.get(row.turnKey);
    if (group === undefined) groups.set(row.turnKey, [row]);
    else group.push(row);
  }
  for (const [key, group] of groups) {
    const ordered = [...group].sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
    const first = ordered[0]!;
    const last = ordered[ordered.length - 1]!;
    const meta = [...new Set([...(first.meta ?? []), ...(last.meta ?? [])])];
    rest.push({
      ...first,
      id: `turn:${key}`,
      time: last.time,
      title: first.title,
      turnClosed: last.turnClosed === true,
      ...(last.turnReason === undefined ? {} : { turnReason: last.turnReason }),
      ...(meta.length === 0 ? { meta: undefined } : { meta }),
    });
  }
  return rest.sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
}

export function buildChatRows(
  view: ExecutorSessionView,
  t: Translate = LOCAL_TRANSLATE,
  selectedAccountIds: readonly string[] = [],
  activity: readonly ActivityEventView[] = view.activity ?? [],
): readonly ChatRow[] {
  const keep = (event: ActivityEventView): boolean => {
    if (selectedAccountIds.length === 0) return true;
    const data = objectOf(event.data) ?? {};
    const target = objectOf(data['target']);
    const accountId = text(data['accountId']) || text(data['account']) || text(target?.['accountId']);
    return accountId === '' || selectedAccountIds.includes(accountId);
  };
  const approvals = new Map<string, ChatRow>();
  for (const approval of view.approvals) approvals.set(approval.actionId, approvalRow(t, approval, view));
  /** 同一个 actionId 只留审批线程，不再重复画一条动作气泡。 */
  const approvalIds = new Set(approvals.keys());
  if (activity.length > 0) {
    const results = new Map<string, string>();
    for (const event of activity) {
      if (event.type !== 'action/result') continue;
      const data = objectOf(event.data) ?? {};
      const actionId = text(data['actionId']);
      if (actionId !== '' && text(data['status']) !== '') results.set(actionId, text(data['status']));
    }
    const rows = activity.filter(keep)
      .map((event) => activityRow(t, event, view, results))
      .filter((row): row is ChatRow => row !== undefined && (row.actionId === undefined || !approvalIds.has(row.actionId)));
    // 审批是独立事实:即使同一个 actionId 已经有动作气泡,也要画出审批线程。
    rows.push(...approvals.values());
    return mergeTurnRows(mergeOrderRows(rows));
  }
  const rows: ChatRow[] = [];
  const statusKey = view.status === 'running' ? 'executor.chat.status.running'
    : view.status === 'stopped' ? 'executor.chat.status.stopped'
      : view.status === 'paused' ? 'executor.chat.status.paused'
        : view.status === 'interrupted' ? 'executor.chat.status.interrupted'
          : view.status === 'failed' ? 'executor.chat.status.failed'
            : 'executor.chat.status.created';
  const statusText = t(statusKey);
  const clockText = view.clock.scheduleKind === null
    ? t('executor.chat.clock.none')
    : `${t('executor.chat.clock.every', { kind: view.clock.scheduleKind === 'every' ? t('executor.chat.clock.second60') : view.clock.scheduleKind })}${view.clock.lastTickAt === null ? '' : ` · ${t('executor.chat.clock.lastTick', { time: new Date(view.clock.lastTickAt).toLocaleTimeString(dateLocale(t), { hour12: false }) })}`}`;
  rows.push({
    id: 'session-status', priority: 'high', kind: 'system', time: view.clock.lastTickAt ?? 0, title: statusText, event: t('executor.chat.event.status'),
    body: `${view.executors.map((entry) => executorLabel(t, entry)).join(' · ') || t('executor.digest.noExecutor')} · ${clockText}`,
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
      title: item.actor === 'human' ? actionName(t, item.name) : `${actorText(t, item.actor)} ${actionName(t, item.name)}`,
      event: t('executor.chat.event.action'),
      status: item.status === 'settled'
        ? { label: item.result === 'rejected' ? t('executor.chat.approval.rejected') : t('executor.chat.result.handled'), tone: item.result === 'rejected' ? 'bad' : 'ok' }
        : { label: t('executor.chat.result.pending'), tone: 'warn' },
      meta: metaOf([
        ...(executorId === '' ? [] : [executorOf(t, view, executorId)]),
        t('executor.chat.admissionMeta', { value: admissionText(t, item.admission) }),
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
      title: fill.instrument === undefined ? t('executor.chat.fill.title') : t('executor.chat.fill.titled', { instrument: fill.instrument }),
      event: t('executor.chat.event.fill'),
      status: { label: t('executor.order.filled'), tone: 'ok' },
      meta: [executorOf(t, view, fill.executorId), fillSourceLabel(t, fill.source)],
      fields: compact([
        field(t('executor.chat.field.side'), sideText(t, fill.side), sideTone(fill.side)),
        field(t('executor.chat.field.qty'), fill.qty),
        field(t('executor.chat.field.price'), fill.price),
        field(t('executor.chat.field.fee'), fill.fee),
      ]),
      fill: { text: `${fill.qty} @ ${fill.price}`, pct: 100, ...(fill.fee === undefined ? {} : { value: t('executor.chat.fill.fee', { fee: fill.fee }) }) },
    });
  }
  rows.push(...approvals.values());
  for (const row of view.reconcile) {
    rows.push({
      id: `reconcile:${row.seq ?? row.executorId}`, priority: 'high', kind: 'reconcile', time: row.seq ?? 0,
      title: row.status === 'resolved' ? t('executor.chat.reconcile.resolved') : row.status === 'failed' ? t('executor.chat.reconcile.failed') : t('executor.chat.reconcile.progress'),
      event: t('executor.chat.event.diff'), tone: row.status === 'failed' ? 'bad' : row.status === 'resolved' ? 'ok' : 'warn',
      ...(row.diff.length === 0 ? {} : { body: t('executor.chat.reconcile.bodyCount', { count: row.diff.length }) }),
    });
  }
  return mergeTurnRows(mergeOrderRows(rows));
}

export type ChatHistoryStatus = 'idle' | 'loading' | 'pendingConsumption' | 'error';

/** Paged window owned by the page-level history store. */
export interface ChatHistoryView {
  readonly activity: readonly ActivityEventView[];
  readonly firstSeq: number;
  readonly hasMore: boolean;
  readonly totalEvents: number;
  readonly loadedEvents: number;
  readonly historyWasPartial?: boolean;
  readonly status: ChatHistoryStatus;
  readonly error?: string;
  loadOlder(options?: { deferConsumption?: boolean }): Promise<void>;
  loadThrough(targetSeq: number): Promise<void>;
  consumeOlder(): boolean;
  retry(): Promise<void>;
}

export interface ChatViewProps {
  readonly t?: Translate;
  readonly view: ExecutorSessionView;
  readonly mode: ChatMode;
  onMode(mode: ChatMode): void;
  readonly pageSize?: number;
  readonly selectedAccountIds?: readonly string[];
  /** Host-backed window; absent only for legacy/local surfaces. */
  readonly chatHistory?: ChatHistoryView;
  /** Conversation-core snapshot; absent only while the page is still booting. */
  readonly conversation?: ExecutorConversationSnapshot;
}

function whoLabel(t: Translate, kind: ChatRow['kind']): string {
  if (kind === 'user') return t('executor.chat.who.user');
  if (kind === 'agent') return t('executor.chat.who.agent');
  if (kind === 'venue') return t('executor.chat.who.venue');
  if (kind === 'session') return t('executor.chat.who.session');
  if (kind === 'approval') return t('executor.chat.who.approval');
  if (kind === 'reconcile') return t('executor.chat.who.reconcile');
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

function annotateTurnKeys(rows: readonly ChatRow[]): ChatRow[] {
  const annotated = [...rows];
  let current: string | undefined;
  for (let index = annotated.length - 1; index >= 0; index -= 1) {
    const row = annotated[index]!;
    if (row.kind === 'turn' && row.turnClosed === true && row.turnKey !== undefined) {
      current = row.turnKey;
      continue;
    }
    if (current !== undefined && row.turnKey === undefined) annotated[index] = { ...row, turnKey: current };
  }
  return annotated;
}

const FOLD_CATEGORY_KEY: Readonly<Record<string, string>> = {
  market: 'executor.chat.foldCategory.market',
  order: 'executor.chat.foldCategory.order',
  fill: 'executor.chat.foldCategory.fill',
  account: 'executor.chat.foldCategory.account',
  agent: 'executor.chat.foldCategory.agent',
  system: 'executor.chat.foldCategory.system',
  error: 'executor.chat.foldCategory.error',
};

function ChatHistoryControl({ t, history, onMore, edgeRef, held }: {
  readonly t: Translate;
  readonly history: ChatHistoryView;
  onMore(): void;
  edgeRef?: import('react').RefObject<HTMLDivElement>;
  held: boolean;
}): ReactElement {
  const state = history.status === 'loading' ? 'loading'
    : history.status === 'pendingConsumption' ? (held ? 'more' : 'processing')
      : history.status === 'error' ? 'error'
        : history.hasMore ? 'more' : 'start';
  const label = state === 'loading' ? t('executor.chat.history.loading')
    : state === 'processing' ? t('executor.chat.history.processing')
      : state === 'error' ? t('executor.chat.history.error')
        : state === 'start' ? t('executor.chat.history.start', { total: history.totalEvents })
          : t('executor.chat.history.more', { loaded: history.loadedEvents, total: history.totalEvents });
  return (
    <div ref={edgeRef} className="dsh-invest-executor-session-chat-history" data-chat-history={state}>
      <button
        type="button"
        disabled={state === 'start' || state === 'loading'}
        onClick={() => {
          if (state === 'error') void history.retry();
          else if (state === 'processing') history.consumeOlder();
          else if (state === 'more') onMore();
        }}
      >
        {state === 'loading' ? <span className="dsh-invest-executor-session-load-dot is-spinning" aria-hidden="true" /> : null}
        <span>{label}</span>
      </button>
    </div>
  );
}

export function ChatView({ t = LOCAL_TRANSLATE, view, mode, pageSize = 8, selectedAccountIds = [], chatHistory, conversation }: ChatViewProps): ReactElement {
  const remote = chatHistory !== undefined;
  const legacyRows = buildChatRows(view, t, selectedAccountIds, chatHistory?.activity ?? view.activity);
  const nodeRows = new Map<string, ChatRow>();
  const rowNodeKey = new Map<string, string>();
  const conversationRows: ChatRow[] = [];
  if (conversation !== undefined) {
    const extras = buildChatRows(view, t, selectedAccountIds, []);
    const sessionExtra = extras.find((row) => row.id === 'session-status');
    const approvalExtras = new Map(extras.filter((row) => row.kind === 'approval').map((row) => [row.actionId ?? '', row]));
    const usedExtras = new Set<string>();
    for (const node of conversation.nodes.values()) {
      if (node.source === 'projection') {
        if (node.projection?.kind === 'session' && sessionExtra !== undefined) {
          usedExtras.add(sessionExtra.id);
          conversationRows.push(sessionExtra);
          continue;
        }
        if (node.projection?.kind === 'approval') {
          const row = approvalExtras.get(node.projection.approval.actionId);
          if (row !== undefined) {
            usedExtras.add(row.id);
            conversationRows.push(row);
          }
          continue;
        }
        if (node.projection?.kind === 'account') continue;
        // Baseline open actions/orders carry a synthetic event and render
        // through the normal row path.
      }
      const built = buildChatRows(view, t, selectedAccountIds, node.events);
      const candidate = node.kind === 'turn-process'
        ? built.find((row) => row.kind === 'turn')
        : built.find((row) => row.kind !== 'approval' && row.id !== 'session-status');
      if (candidate === undefined) continue;
      if (node.kind === 'clock-tick') {
        const turn = conversation.turns.find((entry) => entry.anchorSeq === node.anchorSeq);
        if (turn !== undefined) {
          const row: ChatRow = {
            ...candidate,
            id: `turn-header:${turn.turn}`,
            kind: 'turn',
            title: t('executor.chat.turn.start', { turn: turn.turn }),
            turnKey: String(turn.turn),
            turnHeader: true,
            turnHeaderStatus: turn.status === 'open' ? t('executor.chat.turnNav.open')
              : turn.status === 'error' ? t('executor.chat.turnNav.failed') : t('executor.chat.turnNav.closed'),
            meta: [
              new Date(turn.time).toLocaleTimeString(dateLocale(t), { hour: '2-digit', minute: '2-digit', hour12: false }),
              turn.tickSeq === null ? '' : `#${String(turn.tickSeq)}`,
            ].filter((value) => value !== ''),
          };
          nodeRows.set(node.key, row);
          conversationRows.push(row);
          continue;
        }
      }
      const row: ChatRow = { ...candidate, ...(node.turn === undefined ? {} : { turnKey: String(node.turn) }) };
      nodeRows.set(node.key, row);
      conversationRows.push(row);
    }
    for (const [nodeKey, row] of nodeRows) rowNodeKey.set(row.id, nodeKey);
    conversationRows.push(...extras.filter((row) => !usedExtras.has(row.id) && (row.kind === 'approval' || row.id === 'session-status')));
    conversationRows.sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
  }
  const rows = conversation !== undefined && conversationRows.length > 0 ? conversationRows : legacyRows;
  const [unread, setUnread] = useState(0);
  const pointerHeld = useRef(false);
  const historyTimer = useRef<number | null>(null);
  const anchor = useRef<ChatAnchor | null>(null);
  const previousLastSeq = useRef(chatHistory?.activity.at(-1)?.seq ?? 0);
  const previousFirstSeq = useRef(chatHistory?.firstSeq ?? 0);
  const didInitialScroll = useRef(false);
  const [following, setFollowing] = useState(true);
  const [historyHeld, setHistoryHeld] = useState(false);
  const [activeTurn, setActiveTurn] = useState<number | null>(null);
  const [jumpingTurn, setJumpingTurn] = useState<number | null>(null);
  const [previewTurn, setPreviewTurn] = useState<number | null>(null);
  const historyEdge = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const scroll = useRef<HTMLElement>(null);
  /** 用户停在底部时跟新;翻历史时不要把他拽回去。 */
  const stickToBottom = useRef(true);
  /** 加载更早时记住 (scrollHeight, scrollTop)，渲染后把锚点放回同一处。 */
  const pendingAnchor = useRef<{ readonly height: number; readonly top: number } | null>(null);
  /** 程序性滚动（贴底 / 恢复锚点）落地前不触发「到顶加载」。 */
  const skipScrollUntil = useRef(0);
  /** 一次只放一页：IntersectionObserver 与 scroll 事件可能同帧触发。 */
  const loadingEarlier = useRef(false);
  const topSentinel = useRef<HTMLDivElement>(null);
  const loadEarlierRef = useRef<() => void>(() => {});
  const accountKey = selectedAccountIds.join('\u0000');
  useEffect(() => {
    if (remote) return;
    pendingAnchor.current = null;
    setVisibleCount(pageSize);
    stickToBottom.current = true;
  }, [mode, pageSize, accountKey, remote]);
  const visible = remote ? rows : rows.slice(-visibleCount);
  const lastVisibleId = visible.at(-1)?.id;
  const turnOutline = conversation?.turns ?? view.turns ?? [];
  const jumpToTurn = async (turn: number, anchorSeq: number): Promise<void> => {
    const node = scroll.current;
    if (node === null) return;
    const find = (): HTMLElement | null => node.querySelector<HTMLElement>(`[data-chat-turn-key="${turn}"]`);
    let row = find();
    if (row === null && chatHistory !== undefined) {
      setJumpingTurn(turn);
      await chatHistory.loadThrough(anchorSeq);
      await new Promise<void>((resolve) => {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { resolve(); });
        else window.setTimeout(resolve, 0);
      });
      row = find();
    }
    if (row !== null) {
      skipScrollUntil.current = Date.now() + 80;
      stickToBottom.current = false;
      setFollowing(false);
      setUnread(0);
      node.scrollTop = Math.max(0, node.scrollTop + row.getBoundingClientRect().top - node.getBoundingClientRect().top - 24);
      setActiveTurn(turn);
    }
    setJumpingTurn(null);
  };
  const loadEarlier = (defer = false): void => {
    if (remote) {
      const node = scroll.current;
      anchor.current = node === null ? null : captureChatAnchor(node);
      void chatHistory.loadOlder({ deferConsumption: defer && pointerHeld.current });
      return;
    }
    if (loadingEarlier.current || visibleCount >= rows.length) return;
    loadingEarlier.current = true;
    const node = scroll.current;
    if (node !== null) pendingAnchor.current = { height: node.scrollHeight, top: node.scrollTop };
    setVisibleCount((count) => Math.min(rows.length, count + pageSize));
  };
  loadEarlierRef.current = loadEarlier;
  useIsomorphicLayoutEffect(() => {
    const node = scroll.current;
    const anchor = pendingAnchor.current;
    if (node === null || anchor === null) {
      loadingEarlier.current = false;
      return;
    }
    pendingAnchor.current = null;
    skipScrollUntil.current = Date.now() + 80;
    node.scrollTop = node.scrollHeight - anchor.height + anchor.top;
    loadingEarlier.current = false;
  }, [visibleCount]);
  useEffect(() => {
    const node = scroll.current;
    if (node !== null && stickToBottom.current) {
      skipScrollUntil.current = Date.now() + 80;
      node.scrollTop = node.scrollHeight;
    }
  }, [lastVisibleId, visibleCount, mode, accountKey]);
  /*
   * 向上翻的预加载：顶部哨兵进入滚动口 160px 就放一页。scroll 事件是
   * 不支持 IntersectionObserver 时的后备；两者共用 loadingEarlier 单飞。
   */
  useEffect(() => {
    if (remote) return undefined;
    const root = scroll.current;
    const target = topSentinel.current;
    if (root === null || target === null || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadEarlierRef.current();
    }, { root, rootMargin: '160px 0px 0px 0px', threshold: 0 });
    observer.observe(target);
    return () => { observer.disconnect(); };
  }, [remote]);
  /*
   * 首屏不足一屏时没有滚动可触发；补到刚好溢出，别把用户留在
   * 「按钮在、但滚不动」的状态。jsdom 没有布局（clientHeight=0），跳过。
   */
  useEffect(() => {
    if (remote) return undefined;
    const node = scroll.current;
    if (node === null || node.clientHeight === 0) return undefined;
    if (visibleCount >= rows.length || node.scrollHeight > node.clientHeight + 1) return undefined;
    const timer = window.setTimeout(() => { loadEarlierRef.current(); }, 16);
    return () => { window.clearTimeout(timer); };
  }, [visibleCount, rows.length, remote]);
  useEffect(() => {
    if (!remote) return undefined;
    const down = (): void => { pointerHeld.current = true; setHistoryHeld(true); };
    const up = (): void => {
      pointerHeld.current = false;
      setHistoryHeld(false);
    };
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchend', up, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('touchstart', down);
      window.removeEventListener('touchend', up);
    };
  }, [remote, chatHistory]);
  useEffect(() => {
    if (!remote || chatHistory === undefined || chatHistory.status !== 'pendingConsumption' || historyHeld) return;
    const frame = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(() => { if (!pointerHeld.current) chatHistory.consumeOlder(); })
      : window.setTimeout(() => { if (!pointerHeld.current) chatHistory.consumeOlder(); }, 0);
    return () => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      else window.clearTimeout(frame);
    };
  }, [remote, chatHistory?.status, chatHistory, historyHeld]);
  useEffect(() => {
    const node = scroll.current;
    if (remote && chatHistory !== undefined && node !== null && anchor.current !== null && chatHistory.firstSeq !== previousFirstSeq.current) {
      restoreChatAnchor(node, anchor.current);
      anchor.current = null;
    }
    previousFirstSeq.current = chatHistory?.firstSeq ?? 0;
  }, [remote, chatHistory?.firstSeq, chatHistory]);
  useEffect(() => {
    const last = chatHistory?.activity.at(-1)?.seq ?? 0;
    const previous = previousLastSeq.current;
    previousLastSeq.current = last;
    if (!remote || last <= previous) return;
    const delta = Math.max(1, last - previous);
    if (stickToBottom.current) { setUnread(0); return; }
    setUnread((count) => count + delta);
  }, [remote, chatHistory?.activity]);
  const [foldState, setFoldState] = useState<FoldState>({ turns: {}, groups: {} });
  const [closingTurns, setClosingTurns] = useState<ReadonlySet<string>>(new Set());
  const lastFocused = useRef<Element | null>(null);
  const annotated = conversation !== undefined ? [...visible] : annotateTurnKeys(visible);
  const conversationFolds: ChatTurnFold[] = conversation === undefined ? [] : conversation.groups.turns.flatMap((turn) => {
    const controlKey = turn.controlKey;
    const control = controlKey === null ? undefined : nodeRows.get(controlKey);
    if (control === undefined) return [];
    const groups: ChatProcessGroup[] = turn.groups.map((group) => ({
      key: group.key,
      rows: group.members.flatMap((key) => { const row = nodeRows.get(key); return row === undefined ? [] : [row]; }),
      nodeKeys: group.members,
      categories: (() => {
        const counts = new Map<ChatFoldCategory, number>();
        for (const entry of group.categories) {
          const category = foldCategoryOfKind(entry.kind);
          counts.set(category, (counts.get(category) ?? 0) + entry.count);
        }
        return [...counts.entries()].map(([category, count]) => ({ category, count }));
      })(),
    })).filter((group) => group.rows.length > 0);
    return [{
      key: `turn:${turn.turn}`,
      turnKey: String(turn.turn),
      control,
      closed: mode === 'detailed' ? false : turn.closed,
      groups,
    }];
  });
  const folds = conversation !== undefined ? conversationFolds : buildTurnFolds(annotated, mode);
  const foldSignature = folds.map((fold) => `${fold.turnKey}:${fold.groups.map((group) => group.rows.map((row) => row.id).join(',')).join('|')}`).join(';');
  const previousFolds = useRef<readonly ChatTurnFold[]>([]);
  useEffect(() => {
    const aliases = stableGroupKeys(previousFolds.current, folds);
    if (aliases.size > 0) {
      setFoldState((state) => {
        const groups = { ...state.groups };
        for (const [next, previous] of aliases) {
          if (groups[previous] !== undefined && groups[next] === undefined) groups[next] = groups[previous]!;
        }
        return { ...state, groups };
      });
    }
    previousFolds.current = folds;
  }, [foldSignature]);
  const previousClosedTurns = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    const closed = new Set(folds.filter((fold) => !isTurnOpen(foldState, fold.key, fold.closed)).map((fold) => fold.key));
    if (previousClosedTurns.current === null) {
      previousClosedTurns.current = closed;
      return undefined;
    }
    const newlyClosed = [...closed].filter((key) => !previousClosedTurns.current?.has(key));
    previousClosedTurns.current = closed;
    if (newlyClosed.length === 0) return undefined;
    const focusedGroup = lastFocused.current?.closest?.('[data-chat-fold]');
    const focusedKey = focusedGroup?.getAttribute('data-chat-anchor-key');
    const focusedFold = focusedKey === undefined ? undefined
      : folds.find((fold) => fold.groups.some((group) => `fold:${group.key}` === focusedKey));
    if (focusedFold !== undefined && newlyClosed.includes(focusedFold.key)) {
      setFoldState((state) => ({ ...state, turns: { ...state.turns, [focusedFold.key]: true } }));
      return undefined;
    }
    setClosingTurns(new Set(newlyClosed));
    const timer = window.setTimeout(() => { setClosingTurns(new Set()); }, 210);
    return () => { window.clearTimeout(timer); };
  }, [foldSignature, foldState.turns]);
  const foldByTurn = new Map(folds.map((fold) => [fold.turnKey, fold]));
  const foldedGroupRows = new Set<string>();
  const groupByFirst = new Map<string, { readonly fold: ChatTurnFold; readonly group: ChatProcessGroup }>();
  for (const fold of folds) {
    for (const group of fold.groups) {
      for (const row of group.rows) foldedGroupRows.add(row.id);
      const first = group.rows[0];
      if (first !== undefined) groupByFirst.set(first.id, { fold, group });
    }
  }
  const renderMiniRow = (row: ChatRow): ReactElement => (
    <div
      key={row.id}
      className="dsh-invest-executor-session-chat-mini"
      data-chat-mini
      data-kind={row.kind}
      data-tone={row.tone}
    >
      <span className="dsh-invest-executor-session-chat-mini-time">{timeOf(row.time)}</span>
      <b>{row.title}</b>
      {row.event === undefined ? null : <span className="dsh-invest-executor-session-chat-mini-text">{row.event}</span>}
      {row.status === undefined ? null : <span className="dsh-invest-executor-session-chat-mini-status" data-tone={row.status.tone}>{row.status.label}</span>}
    </div>
  );
  const renderGroup = (fold: ChatTurnFold, group: ChatProcessGroup, closing: boolean): ReactElement => {
    const open = closing || isGroupOpen(foldState, group.key);
    return (
      <div key={group.key} className="dsh-invest-executor-session-chat-fold" data-chat-fold data-chat-anchor-key={`fold:${group.key}`} data-chat-turn-closing={closing || undefined}>
        <button
          type="button"
          className="dsh-invest-executor-session-chat-fold-header"
          data-chat-fold-header
          aria-expanded={open}
          onClick={(event) => { event.currentTarget.focus(); setFoldState((state) => reduceFoldState(state, { type: 'toggle-group', key: group.key })); }}
        >
          <span className="dsh-invest-executor-session-chat-fold-chevron" data-open={open} aria-hidden="true">›</span>
          <span className="dsh-invest-executor-session-chat-fold-categories">
            {group.categories.map((entry) => `${t(FOLD_CATEGORY_KEY[entry.category] ?? 'executor.chat.foldCategory.system')} ${entry.count}`).join(' · ')}
          </span>
        </button>
        <div className="dsh-invest-executor-session-chat-fold-body" data-chat-fold-open={open}>
          <div className="dsh-invest-executor-session-chat-fold-inner">{group.nodeKeys !== undefined
            ? group.nodeKeys.map((key) => (
              <NodeSeat
                key={key}
                store={conversation?.nodes ?? { source: () => ({ getSnapshot: () => undefined, subscribe: () => () => {} }) } as unknown as ExecutorNodeStore}
                nodeKey={key}
                render={() => { const row = nodeRows.get(key); return row === undefined ? null : (mode === 'detailed' ? renderRow(row) : renderMiniRow(row)); }}
              />
            ))
            : group.rows.map((row) => mode === 'detailed' ? renderRow(row) : renderMiniRow(row))}</div>
        </div>
      </div>
    );
  };
  const renderTurnControl = (row: ChatRow, fold: ChatTurnFold): ReactElement => {
    const open = isTurnOpen(foldState, fold.key, fold.closed);
    return (
      <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind="turn" data-align="center" data-density={mode} data-chat-turn-key={row.turnKey}>
        <button
          type="button"
          className="dsh-invest-executor-session-chat-turn dsh-invest-executor-session-chat-turn-control"
          data-chat-turn-control
          data-chat-turn-key={fold.turnKey}
          aria-expanded={open}
          onClick={(event) => {
            event.currentTarget.focus();
            setFoldState((state) => (open
              ? reduceFoldState(state, { type: 'reset-turn', key: fold.key, groups: fold.groups.map((group) => group.key) })
              : reduceFoldState(state, { type: 'toggle-turn', key: fold.key })));
          }}
        >
          <span>{row.title}</span>
          {row.meta === undefined ? null : <small>{row.meta.join(' · ')}</small>}
          <span className="dsh-invest-executor-session-chat-turn-chevron" data-open={open} aria-hidden="true">›</span>
        </button>
      </div>
    );
  };
  const renderTurnRows = (): readonly ReactElement[] => {
    const renderedGroups = new Set<string>();
    const elements: ReactElement[] = [];
    for (const row of annotated) {
      if (row.turnHeader === true) {
        const header = (
          <div className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind="turn" data-align="center" data-density={mode} data-chat-turn-header>
            <div className="dsh-invest-executor-session-chat-turn" data-chat-turn>
              <span>{row.title}</span>
              {row.meta === undefined ? null : <small>{row.meta.join(' · ')}</small>}
              {row.turnHeaderStatus === undefined ? null : <span className="dsh-invest-executor-session-chat-turn-status" data-chat-turn-status={row.turnHeaderStatus}>{row.turnHeaderStatus}</span>}
            </div>
          </div>
        );
        const nodeKey = rowNodeKey.get(row.id);
        elements.push(nodeKey !== undefined && conversation !== undefined
          ? <NodeSeat key={row.id} store={conversation.nodes} nodeKey={nodeKey} render={() => header} />
          : <div key={row.id}>{header}</div>);
        continue;
      }
      const first = groupByFirst.get(row.id);
      if (first !== undefined) {
        const closing = closingTurns.has(first.fold.key);
        if (!isTurnOpen(foldState, first.fold.key, first.fold.closed) && !closing) continue;
        if (renderedGroups.has(first.group.key)) continue;
        renderedGroups.add(first.group.key);
        elements.push(renderGroup(first.fold, first.group, closing));
        continue;
      }
      if (foldedGroupRows.has(row.id)) continue;
      const fold = row.turnKey === undefined ? undefined : foldByTurn.get(row.turnKey);
      if (row.kind === 'turn' && fold !== undefined) {
        const controlNodeKey = rowNodeKey.get(row.id);
        elements.push(controlNodeKey !== undefined && conversation !== undefined
          ? <NodeSeat key={row.id} store={conversation.nodes} nodeKey={controlNodeKey} render={() => renderTurnControl(row, fold)} />
          : renderTurnControl(row, fold));
        continue;
      }
      const nodeKey = rowNodeKey.get(row.id);
      elements.push(nodeKey !== undefined && conversation !== undefined
        ? <NodeSeat key={row.id} store={conversation.nodes} nodeKey={nodeKey} render={() => renderRow(row)} />
        : renderRow(row));
    }
    return elements;
  };

  const scrollMemoryKey = `dsh-invest:chat-scroll:${view.executorSessionId}`;
  const rememberScroll = (): void => {
    if (!remote) return;
    const node = scroll.current;
    if (node === null) return;
    const captured = captureChatAnchor(node);
    saveChatScrollPosition(view.executorSessionId, {
      ...(captured === null ? {} : { anchorKey: captured.key, anchorOffset: captured.offset }),
      scrollTop: node.scrollTop,
      following: stickToBottom.current,
      at: Date.now(),
    });
    try {
      sessionStorage.setItem(scrollMemoryKey, JSON.stringify({
        ...(captured === null ? {} : { key: captured.key, offset: captured.offset }),
        scrollTop: node.scrollTop,
      }));
    } catch { /* storage disabled */ }
  };
  useIsomorphicLayoutEffect(() => {
    if (!remote) return;
    if (didInitialScroll.current) return;
    const node = scroll.current;
    if (node === null) return;
    didInitialScroll.current = true;
    if (historyTimer.current !== null) { window.clearTimeout(historyTimer.current); historyTimer.current = null; }
    let saved: { key?: string; offset?: number; scrollTop?: number } | null = null;
    const owned = readChatScrollPosition(view.executorSessionId);
    if (owned?.anchorKey !== undefined) saved = { key: owned.anchorKey, offset: owned.anchorOffset, scrollTop: owned.scrollTop };
    if (saved === null) {
      try {
        const raw = sessionStorage.getItem(scrollMemoryKey);
        if (raw !== null) saved = JSON.parse(raw) as { key?: string; offset?: number; scrollTop?: number };
      } catch { /* storage disabled */ }
    }
    const restored = saved?.key !== undefined && saved.offset !== undefined
      ? restoreChatAnchor(node, { key: saved.key, offset: saved.offset })
      : false;
    if (!restored && saved?.scrollTop !== undefined && Number.isFinite(saved.scrollTop) && saved.scrollTop >= 0) {
      node.scrollTop = saved.scrollTop;
    } else if (!restored) {
      node.scrollTop = node.scrollHeight;
    }
    stickToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
    setFollowing(stickToBottom.current);
    setActiveTurn(turnOutline.at(-1)?.turn ?? null);
  }, [remote, scrollMemoryKey]);
  useEffect(() => () => { rememberScroll(); }, [remote, scrollMemoryKey]);

  const approvalOf = (actionId: string | undefined): ApprovalView | undefined => actionId === undefined
    ? undefined
    : view.approvals.find((approval) => approval.actionId === actionId);
  const timeOf = (time: number): string => new Date(time).toLocaleTimeString(dateLocale(t), { hour12: false });

  /** 系统通知：详细显示正文；平衡只给关键/错误；精简只留一行状态。 */
  const renderNotice = (row: ChatRow): ReactElement => {
    const showDetail = mode === 'detailed' || (mode === 'balanced' && (row.tone === 'bad' || row.priority === 'high'));
    const meta = mode === 'detailed' && row.meta !== undefined && row.meta.length > 0 ? row.meta.join(' · ') : undefined;
    return (
      <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind="system" data-align="start" data-density={mode} data-tone={row.tone ?? 'muted'}>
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
  const renderApproval = (row: ChatRow, approval: ApprovalView): ReactElement => {
    const orderCard = approval.orderView === undefined ? undefined : executorOrderCard({ t, view, order: approval.orderView });
    return (
      <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind="approval" data-align="start" data-density={mode}>
        <div className="dsh-invest-executor-session-chat-aside">
          <span className="dsh-invest-executor-session-chat-who">{t('executor.chat.who.approval')}</span>
          <span className="dsh-invest-executor-session-chat-time" data-chat-time>{timeOf(row.time)}</span>
        </div>
        <div className="dsh-invest-executor-session-chat-bubble" data-tone={row.tone ?? 'warn'}>
          <ApprovalThread t={t} view={approval} density={mode} {...(orderCard === undefined ? {} : { orderCard })} />
        </div>
      </div>
    );
  };

  const renderRow = (row: ChatRow): ReactElement => {
    if (row.kind === 'turn') {
      return (
        <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind="turn" data-align="center" data-density={mode} data-chat-turn-key={row.turnKey}>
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
      <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind={row.kind} data-align={user ? 'end' : 'start'} data-density={mode}>
        <div className="dsh-invest-executor-session-chat-aside">
          {user ? (
            <span className="dsh-invest-executor-session-chat-user-title" data-chat-title>{row.title}</span>
          ) : <span className="dsh-invest-executor-session-chat-who">{whoLabel(t, row.kind)}</span>}
          <span className="dsh-invest-executor-session-chat-time" data-chat-time>{timeOf(row.time)}</span>
          {!user || row.status === undefined ? null : mode === 'compact' ? (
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
              {row.status === undefined ? null : mode === 'compact' ? (
                <span className="dsh-invest-executor-session-chat-status-dot" data-chat-status data-tone={row.status.tone} title={row.status.label} aria-label={row.status.label} />
              ) : (
                <span className="dsh-invest-executor-session-chat-status" data-chat-status data-tone={row.status.tone}>{row.status.label}</span>
              )}
            </div>
          )}
          {row.body === undefined ? null : (
            <div className="dsh-invest-executor-session-chat-body" data-chat-body>{row.body}</div>
          )}
          {fields.length === 0 ? null : <ChatFields fields={fields} />}
          {row.fill === undefined || mode === 'compact' ? null : <ChatFillLine fill={row.fill} />}
          {mode !== 'detailed' || row.stages === undefined || row.stages.length < 2 ? null : (
            <div className="dsh-invest-executor-session-chat-stages" data-chat-stages>{row.stages.join(' → ')}</div>
          )}
        </div>
        ) : null}
      </div>
    );
  };
  const legacyGroups = groupRows(visible, mode);
  return (
    <div className="dsh-invest-executor-session-chat-shell">
    <section
      ref={scroll}
      className="dsh-invest-executor-session-pane dsh-invest-executor-session-chat"
      data-chat
      data-mode={mode}
      data-chat-parity-issues={conversation === undefined ? undefined : String(conversation.parityIssues.length)}
      onFocusCapture={(event) => { lastFocused.current = event.target as Element; }}
      onScroll={() => {
        const node = scroll.current;
        if (node === null) return;
        if (Date.now() < skipScrollUntil.current) return;
        const atBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
        stickToBottom.current = atBottom;
        setFollowing(atBottom);
        if (atBottom) setUnread(0);
        if (remote) {
          rememberScroll();
          const outline = view.turns ?? [];
          const rootTop = node.getBoundingClientRect().top;
          let nextActive = outline[0]?.turn ?? null;
          for (const turn of outline) {
            const row = node.querySelector<HTMLElement>(`[data-chat-turn-key="${turn.turn}"]`);
            if (row !== null && row.getBoundingClientRect().top <= rootTop + 48) nextActive = turn.turn;
          }
          if (nextActive !== activeTurn) setActiveTurn(nextActive);
          const edge = historyEdge.current;
          if (edge === null) return;
          if (historyTimer.current !== null) { window.clearTimeout(historyTimer.current); historyTimer.current = null; }
          const rootRect = node.getBoundingClientRect();
          const edgeRect = edge.getBoundingClientRect();
          const distance = edgeRect.bottom >= rootRect.top ? edgeRect.bottom - rootRect.top : Number.POSITIVE_INFINITY;
          if (chatHistory.status === 'idle' && chatHistory.hasMore && shouldPrefetchHistory(distance, node.clientHeight)) {
            historyTimer.current = window.setTimeout(() => {
              historyTimer.current = null;
              loadEarlier(true);
            }, HISTORY_SAMPLE_MS);
          }
          return;
        }
        if (node.scrollTop < 96 && visibleCount < rows.length) loadEarlier();
      }}
    >
      <div ref={topSentinel} className="dsh-invest-executor-session-chat-history-sentinel" data-chat-history-sentinel aria-hidden="true" />
      {remote && (chatHistory.hasMore || chatHistory.historyWasPartial === true)
        ? <ChatHistoryControl t={t} history={chatHistory} onMore={() => loadEarlier(false)} edgeRef={historyEdge} held={historyHeld} />
        : null}
      {!remote && visibleCount < rows.length ? (
        <button className="dsh-invest-executor-session-load-earlier" type="button" data-load-earlier onClick={() => loadEarlier()}>
          <span className="dsh-invest-executor-session-load-dot" aria-hidden="true" />
          {t('executor.chat.loadEarlier')}
        </button>
      ) : null}
      <div className="dsh-invest-executor-session-chat-rows">
        {folds.length > 0 ? renderTurnRows() : legacyGroups.map((group) => group.kind === 'fold' ? (
          <details key={group.key} className="dsh-invest-executor-session-chat-fold" data-chat-fold data-chat-anchor-key={`fold:${group.key}`}>
            <summary>
              <span className="dsh-invest-executor-session-chat-fold-chevron" aria-hidden="true">›</span>
              {t('executor.chat.folded', { count: group.rows.length })}
            </summary>
            <div className="dsh-invest-executor-session-chat-fold-body">{group.rows.map(renderRow)}</div>
          </details>
        ) : renderRow(group.row))}
      </div>
      {remote && turnOutline.length > 1 ? (() => { const navWindow = turnNavWindow(turnOutline, activeTurn); return (
        <nav
          className="dsh-invest-executor-session-chat-turn-nav"
          data-chat-turn-nav
          aria-label={t('executor.chat.turnNav.aria')}
          onPointerLeave={() => { setPreviewTurn(null); }}
        >
          <div className="dsh-invest-executor-session-chat-turn-nav-rail">
            {navWindow.turns.map((turn, navIndex) => (
              <button
                key={turn.turn}
                type="button"
                data-chat-turn-nav-item
                data-turn={turn.turn}
                data-status={turn.status}
                data-active={turn.turn === activeTurn || undefined}
                data-busy={turn.turn === jumpingTurn || undefined}
                disabled={jumpingTurn !== null}
                aria-current={turn.turn === activeTurn ? 'true' : undefined}
                aria-busy={turn.turn === jumpingTurn || undefined}
                aria-label={t('executor.chat.turnNav.jump', { turn: turn.turn })}
                onPointerEnter={() => { setPreviewTurn(turn.turn); }}
                onFocus={() => { setPreviewTurn(turn.turn); }}
                onBlur={() => { setPreviewTurn(null); }}
                aria-posinset={navWindow.start + navIndex + 1}
                aria-setsize={navWindow.total}
                onKeyDown={(event) => {
                  const next = nextTurnNavIndex(navIndex, event.key, navWindow.turns.length);
                  if (next === null) return;
                  event.preventDefault();
                  const buttons = event.currentTarget.closest('[data-chat-turn-nav]')?.querySelectorAll<HTMLElement>('[data-chat-turn-nav-item]');
                  buttons?.[next]?.focus();
                }}
                onClick={() => void jumpToTurn(turn.turn, turn.anchorSeq)}
              />
            ))}
          </div>
          {previewTurn !== null && (() => {
            const preview = turnOutline.find((turn) => turn.turn === previewTurn);
            if (preview === undefined) return null;
            return (
              <div className="dsh-invest-executor-session-chat-turn-preview" role="tooltip">
                <strong>{t('executor.chat.turnNav.turn', { turn: preview.turn })}</strong>
                <span>{preview.status === 'open' ? t('executor.chat.turnNav.open')
                  : preview.status === 'error' ? t('executor.chat.turnNav.failed')
                    : preview.reason === undefined ? t('executor.chat.turnNav.closed') : reasonText(t, preview.reason)}</span>
              </div>
            );
          })()}
        </nav>
      ); })() : null}
    </section>
      {remote && (!following || unread > 0) ? (
        <button
          className="dsh-invest-executor-session-chat-new-events"
          type="button"
          data-chat-new-events
          data-chat-to-bottom
          aria-label={unread > 0 ? t('executor.chat.newEvents', { count: unread }) : t('executor.chat.toBottom')}
          onClick={() => {
            const node = scroll.current;
            stickToBottom.current = true;
            setFollowing(true);
            setUnread(0);
            if (node !== null) node.scrollTop = node.scrollHeight;
          }}
        >
          <span className="dsh-invest-executor-session-chat-new-events-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
          </span>
          <span>{unread > 0 ? t('executor.chat.newEvents', { count: unread }) : t('executor.chat.toBottom')}</span>
        </button>
      ) : null}
    </div>
  );
}
