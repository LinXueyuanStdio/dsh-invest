import { ACTION_LABELS, ApprovalThread } from 'dsh-invest-executor-action-ui';
import type { ActivityEventView, ApprovalView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { executorName, fillSourceLabel, orderStatusLabel } from './labels.ts';
import type { ChatMode } from './state.ts';

export interface ChatRow {
  readonly id: string;
  readonly kind: 'user' | 'agent' | 'venue' | 'system' | 'approval' | 'reconcile';
  readonly time: number;
  readonly title: string;
  readonly body?: string;
  readonly actionId?: string;
}

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function text(value: unknown): string { return typeof value === 'string' ? value : ''; }
function numText(value: unknown): string { return typeof value === 'number' && Number.isFinite(value) ? String(value) : ''; }

const REASON_LABEL: Readonly<Record<string, string>> = {
  completed: '正常完成', stopped: '被停止', error: '出错', timeout: '超时',
  abort: '被中止', aborted: '被中止', schedule: '按时钟推进', manual: '手动触发', restart: '重启后恢复',
};

function reasonText(value: unknown): string {
  const raw = text(value);
  if (raw === '') return '';
  return REASON_LABEL[raw] ?? '原因已记录';
}

const VERDICT_LABEL: Readonly<Record<string, string>> = {
  allow: '通过', pass: '通过', approve: '通过', warn: '有提醒', deny: '拦截', reject: '拒绝', block: '拦截',
};

const ACTION_RESULT_LABEL: Readonly<Record<string, string>> = {
  accepted: '已受理', rejected: '被拒绝', unknown: '状态未知', pending: '等待处理',
};

function orderTitle(status: string): string {
  const label = orderStatusLabel(status);
  if (status === 'filled') return '订单已全部成交';
  if (status === 'partial') return '订单部分成交';
  if (status === 'canceled' || status === 'cancelled') return '订单已撤销';
  if (status === 'rejected') return '订单被交易所拒绝';
  if (status === 'unknown') return '订单状态待确认';
  return `订单${label}`;
}

function activityRow(event: ActivityEventView): ChatRow {
  const data = objectOf(event.data) ?? {};
  const base = { id: `event:${String(event.seq)}`, time: event.time };
  switch (event.type) {
    case 'session/created': return { ...base, kind: 'system', title: '创建执行会话' };
    case 'session/running': return { ...base, kind: 'system', title: '执行会话开始运行' };
    case 'session/paused': return { ...base, kind: 'system', title: '执行会话已暂停' };
    case 'session/stopped': return { ...base, kind: 'system', title: '执行会话已停止', body: reasonText(data['reason']) };
    case 'session/interrupted': return { ...base, kind: 'system', title: '执行会话中断' };
    case 'session/failed': return { ...base, kind: 'system', title: '执行会话失败', body: '查看轨迹或会话日志中的错误原因。' };
    case 'title/title': return { ...base, kind: 'system', title: text(data['text']) };
    case 'clock/started': return { ...base, kind: 'system', title: '时钟已启动' };
    case 'clock/tick': return { ...base, kind: 'system', title: `时钟推进到第 ${numText(data['barCount']) || '—'} 根 bar`, body: `合并 ${numText(data['coalescedCount']) || '0'} 次请求` };
    case 'clock/coalesced': return { ...base, kind: 'system', title: '时钟合并了一次请求', body: `${numText(data['pendingCount']) || '—'} 个等待` };
    case 'clock/stopped': return { ...base, kind: 'system', title: '时钟已停止', body: reasonText(data['reason']) };
    case 'turn/start': return { ...base, kind: 'agent', title: `Agent 开始第 ${numText(data['turn'])} 轮` };
    case 'turn/end': return { ...base, kind: 'agent', title: `Agent 第 ${numText(data['turn'])} 轮结束`, body: reasonText(data['reason']) };
    case 'step/start': return { ...base, kind: 'agent', title: `Agent 第 ${numText(data['step'])} 步开始` };
    case 'step/end': {
      const status = text(data['status']);
      return { ...base, kind: 'agent', title: `Agent 第 ${numText(data['step'])} 步${status === 'ok' || status === '' ? '完成' : '中断'}`, body: status === 'error' ? '这一步出错了。' : '' };
    }
    case 'action/call': {
      const target = objectOf(data['target']);
      const actor = text(data['actor']);
      const name = text(data['name']);
      const executorId = text(target?.['executorId']) || text(data['executorId']);
      return {
        ...base,
        kind: actor === 'human' ? 'user' : 'agent',
        title: ACTION_LABELS[name] ?? '交易动作',
        body: executorId === '' ? '' : `发往 ${executorName(executorId)}`,
        actionId: text(data['actionId']),
      };
    }
    case 'action/result': {
      const status = text(data['status']);
      return { ...base, kind: 'agent', title: `动作${ACTION_RESULT_LABEL[status] ?? '已处理'}`, body: status === 'rejected' ? '动作被拒绝，未提交给执行器。' : '' };
    }
    case 'risk/assess': {
      const verdict = text(data['verdict']);
      return { ...base, kind: 'system', title: `风控${VERDICT_LABEL[verdict] ?? '已评估'}`, body: text(data['reason']) === '' ? '' : '风控给这条动作加了说明，详见轨迹。' };
    }
    case 'venue/call': return { ...base, kind: 'venue', title: '已向交易所发出请求', body: `${executorName(text(data['executorId']))} · 等待回报` };
    case 'venue/result': {
      const status = text(data['status']);
      const latency = numText(data['latencyMs']);
      return { ...base, kind: 'venue', title: status === 'error' ? '交易所返回失败' : '交易所已返回', body: `${latency === '' ? '' : `${latency} ms · `}${status === 'error' ? '稍后会重试或对账' : '结果已写入订单台账'}` };
    }
    case 'venue/error': return { ...base, kind: 'venue', title: '交易所返回错误', body: '请求被拒绝或超时，详情已记录到轨迹。' };
    case 'order/intent': case 'order/ack': case 'order/partial': case 'order/filled': case 'order/canceled': case 'order/rejected': case 'order/unknown': {
      const status = event.type.slice('order/'.length);
      const qty = numText(data['qty']);
      const price = numText(data['price']);
      const detail = [text(data['instrument']), qty === '' ? '' : qty, price === '' ? '' : `@ ${price}`].filter((part) => part !== '').join(' ');
      return { ...base, kind: 'venue', title: orderTitle(status), body: detail };
    }
    case 'fill/fill': {
      const qty = numText(data['qty']);
      const price = numText(data['price']);
      const fee = numText(data['fee']);
      return { ...base, kind: 'venue', title: '成交回报', body: `${qty} @ ${price}${fee === '' ? '' : ` · 手续费 ${fee}`}` };
    }
    case 'account/snapshot': {
      const equity = numText(data['equity']);
      const currency = text(data['currency']);
      return { ...base, kind: 'system', title: '账户余额更新', body: equity === '' ? '' : `${currency} ${equity}` };
    }
    case 'position/snapshot': {
      const qty = numText(data['qty']);
      const avg = numText(data['avg']);
      return { ...base, kind: 'system', title: '持仓更新', body: [text(data['instrument']), qty === '' ? '' : qty, avg === '' ? '' : `均价 ${avg}`].filter((part) => part !== '').join(' ') };
    }
    case 'error/error': return { ...base, kind: 'system', title: '执行出错', body: '已记录到轨迹，可在轨迹里查看完整原因。' };
    default: {
      if (event.type.startsWith('stream/')) return { ...base, kind: 'system', title: '实时连接状态变化', body: '连接恢复后会自动继续接收回报。' };
      if (event.type.startsWith('approval/')) return { ...base, kind: 'approval', title: '审批状态更新' };
      if (event.type.startsWith('reconcile/')) return { ...base, kind: 'reconcile', title: '对账状态更新' };
      return { ...base, kind: 'system', title: '会话事件' };
    }
  }
}

export function buildChatRows(view: ExecutorSessionView, selectedAccountIds: readonly string[] = []): readonly ChatRow[] {
  const keep = (event: ActivityEventView): boolean => {
    if (selectedAccountIds.length === 0) return true;
    const data = objectOf(event.data) ?? {};
    const target = objectOf(data['target']);
    const accountId = text(data['accountId']) || text(data['account']) || text(target?.['accountId']);
    return accountId === '' || selectedAccountIds.includes(accountId);
  };
  const approvals = new Map<string, ChatRow>();
  for (const approval of view.approvals) {
    approvals.set(approval.actionId, {
      id: `approval:${approval.actionId}`,
      kind: 'approval',
      time: approval.deadline ?? 0,
      title: '审批请求',
      actionId: approval.actionId,
    });
  }
  if ((view.activity ?? []).length > 0) {
    const rows = (view.activity ?? []).filter(keep).map(activityRow);
    const seen = new Set(rows.map((row) => row.actionId).filter((id): id is string => id !== undefined));
    for (const [actionId, row] of approvals) if (!seen.has(actionId)) rows.push(row);
    return rows.sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
  }
  const rows: ChatRow[] = [];
  const statusText = view.status === 'running' ? '执行会话运行中' : view.status === 'stopped' ? '执行会话已停止' : view.status === 'paused' ? '执行会话已暂停' : view.status === 'interrupted' ? '执行会话已中断' : view.status === 'failed' ? '执行会话失败' : '执行会话已创建';
  const clockText = view.clock.scheduleKind === null
    ? '时钟尚未启动'
    : `每 ${view.clock.scheduleKind === 'every' ? '60 秒' : view.clock.scheduleKind} 一个 tick${view.clock.lastTickAt === null ? '' : ` · 最近 tick ${new Date(view.clock.lastTickAt).toLocaleTimeString('zh-CN', { hour12: false })}`}`;
  rows.push({ id: 'session-status', kind: 'system', time: view.clock.lastTickAt ?? 0, title: statusText, body: `${view.executors.map((entry) => executorName(entry.pluginId)).join(' · ') || '未连接执行器'} · ${clockText}` });
  for (const item of view.inbox) {
    rows.push({
      id: `inbox:${item.actionId}`,
      kind: item.actor === 'human' ? 'user' : 'agent',
      time: item.time,
      title: ACTION_LABELS[item.name] ?? '交易动作',
      ...(item.rationale === undefined ? {} : { body: item.rationale }),
      actionId: item.actionId,
    });
  }
  for (const fill of view.fills) {
    rows.push({
      id: `fill:${fill.fillId}`,
      kind: 'venue',
      time: fill.time ?? 0,
      title: '成交回报',
      body: `${fill.qty} @ ${fill.price} · ${fillSourceLabel(fill.source)}`,
    });
  }
  rows.push(...approvals.values());
  for (const row of view.reconcile) {
    rows.push({ id: `reconcile:${row.seq ?? row.executorId}`, kind: 'reconcile', time: row.seq ?? 0, title: '对账进度' });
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
  if (kind === 'agent') return 'Agent';
  if (kind === 'venue') return '交易所';
  if (kind === 'approval') return '审批';
  if (kind === 'reconcile') return '对账';
  return '';
}

export function ChatView({ view, mode, pageSize = 8, selectedAccountIds = [] }: ChatViewProps): ReactElement {
  const rows = buildChatRows(view, selectedAccountIds);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const scroll = useRef<HTMLElement>(null);
  useEffect(() => { setVisibleCount(pageSize); }, [mode, pageSize]);
  const visible = rows.slice(-visibleCount);
  const approvalOf = (actionId: string | undefined): ApprovalView | undefined => actionId === undefined
    ? undefined
    : view.approvals.find((approval) => approval.actionId === actionId);
  return (
    <section
      ref={scroll}
      className="dsh-invest-executor-session-pane dsh-invest-executor-session-chat"
      data-chat
      data-mode={mode}
      onScroll={() => {
        if (scroll.current !== null && scroll.current.scrollTop < 32 && visibleCount < rows.length) {
          setVisibleCount((count) => Math.min(rows.length, count + pageSize));
        }
      }}
    >
      {visibleCount < rows.length ? (
        <button className="dsh-invest-executor-session-load-earlier" type="button" data-load-earlier onClick={() => setVisibleCount((count) => count + pageSize)}>
          <span className="dsh-invest-executor-session-load-dot" aria-hidden="true" />
          加载更早
        </button>
      ) : null}
      <div className="dsh-invest-executor-session-chat-rows">
        {visible.map((row) => row.kind === 'system' ? (
          <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-kind={row.kind} data-align="start" data-density={mode}>
            <div className="dsh-invest-executor-session-chat-notice">
              <span className="dsh-invest-executor-session-chat-notice-dot" aria-hidden="true" />
              <span className="dsh-invest-executor-session-chat-notice-text" data-chat-title>{row.title}</span>
              {row.body === undefined || mode === 'compact' ? null : <span className="dsh-invest-executor-session-chat-notice-detail">{row.body}</span>}
              <time className="dsh-invest-executor-session-chat-notice-time">{new Date(row.time).toLocaleTimeString('zh-CN', { hour12: false })}</time>
            </div>
          </div>
        ) : (
          <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-kind={row.kind} data-align={row.kind === 'user' ? 'end' : 'start'} data-density={mode}>
            <div className="dsh-invest-executor-session-chat-aside">
              {row.kind === 'user' ? null : <span className="dsh-invest-executor-session-chat-who">{whoLabel(row.kind)}</span>}
              <span className="dsh-invest-executor-session-chat-time" data-chat-time>{new Date(row.time).toLocaleTimeString('zh-CN', { hour12: false })}</span>
            </div>
            <div className="dsh-invest-executor-session-chat-bubble">
              <div className="dsh-invest-executor-session-chat-title" data-chat-title>{row.title}</div>
              {row.kind === 'approval' ? (
                approvalOf(row.actionId) === undefined ? null : (
                  <ApprovalThread view={approvalOf(row.actionId)!} density={mode} />
                )
              ) : row.body === undefined || (mode === 'compact' && row.kind !== 'user') ? null : (
                <div className="dsh-invest-executor-session-chat-body" data-chat-body>{row.body}</div>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
