import { describeAction } from 'dsh-invest-executor-action-ui';
import type { ActivityEventView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { useEffect, useRef, useState, type ReactElement } from 'react';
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
function number(value: unknown): string { return typeof value === 'number' && Number.isFinite(value) ? String(value) : ''; }

function activityRow(event: ActivityEventView): ChatRow | undefined {
  const data = objectOf(event.data) ?? {};
  const base = { id: `event:${String(event.seq)}`, time: event.time };
  switch (event.type) {
    case 'session/created': return { ...base, kind: 'system', title: '创建执行会话' };
    case 'session/running': return { ...base, kind: 'system', title: '执行会话开始运行' };
    case 'session/paused': return { ...base, kind: 'system', title: '执行会话已暂停' };
    case 'session/stopped': return { ...base, kind: 'system', title: '执行会话已停止', body: text(data['reason']) };
    case 'session/interrupted': return { ...base, kind: 'system', title: '执行会话中断' };
    case 'session/failed': return { ...base, kind: 'system', title: '执行会话失败' };
    case 'title/title': return { ...base, kind: 'system', title: text(data['text']) };
    case 'clock/started': return { ...base, kind: 'system', title: '时钟已启动', body: text(objectOf(data['schedule'])?.['kind']) };
    case 'clock/tick': return { ...base, kind: 'system', title: `时钟 tick · ${text(data['cause'])}`, body: `bar ${number(data['barCount'])} · coalesced ${number(data['coalescedCount'])}` };
    case 'clock/coalesced': return { ...base, kind: 'system', title: '时钟合并请求', body: `${text(data['cause'])} × ${number(data['pendingCount'])}` };
    case 'clock/stopped': return { ...base, kind: 'system', title: '时钟已停止', body: text(data['reason']) };
    case 'turn/start': return { ...base, kind: 'system', title: `第 ${number(data['turn'])} 轮开始` };
    case 'turn/end': return { ...base, kind: 'system', title: `第 ${number(data['turn'])} 轮结束`, body: text(data['reason']) };
    case 'step/start': return { ...base, kind: 'agent', title: `步骤 ${number(data['step'])} 开始` };
    case 'step/end': return { ...base, kind: 'agent', title: `步骤 ${number(data['step'])} ${text(data['status']) }` };
    case 'action/call': {
      const target = objectOf(data['target']);
      const actor = text(data['actor']);
      return { ...base, kind: actor === 'human' ? 'user' : 'agent', title: `提交动作 · ${text(data['name'])}`, body: `${text(data['actionId'])} → ${target?.kind === 'compose' ? '组合' : text(target?.['executorId'])}`, actionId: text(data['actionId']) };
    }
    case 'action/result': return { ...base, kind: 'agent', title: `动作结果 · ${text(data['status'])}`, body: text(data['actionId']) };
    case 'risk/assess': return { ...base, kind: 'system', title: `风控 · ${text(data['verdict'])}`, body: text(data['reason']) };
    case 'venue/call': return { ...base, kind: 'venue', title: '调用交易所', body: `${text(data['executorId'])} · ${text(data['requestId'])}` };
    case 'venue/result': return { ...base, kind: 'venue', title: '交易所返回', body: `${text(data['status'])} · ${number(data['latencyMs'])}ms` };
    case 'venue/error': return { ...base, kind: 'venue', title: '交易所错误', body: text(data['code']) };
    case 'order/intent': case 'order/ack': case 'order/partial': case 'order/filled': case 'order/canceled': case 'order/rejected': case 'order/unknown':
      return { ...base, kind: 'venue', title: `订单 ${text(data['status'])}`, body: `${text(data['clientOrderId'])} ${number(data['qty'])} @ ${number(data['price'])}` };
    case 'fill/fill': return { ...base, kind: 'venue', title: '成交回报', body: `${number(data['qty'])} @ ${number(data['price'])} · fee ${number(data['fee'])}` };
    case 'account/snapshot': return { ...base, kind: 'system', title: '账户快照', body: `${text(data['currency'])} ${number(data['equity'])}` };
    case 'position/snapshot': return { ...base, kind: 'system', title: '持仓快照', body: `${text(data['instrument'])} ${number(data['qty'])} @ ${number(data['avg'])}` };
    case 'error/error': return { ...base, kind: 'system', title: '执行错误', body: `${text(data['code'])}` };
    default: return { ...base, kind: 'system', title: event.type };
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
  if ((view.activity ?? []).length > 0) {
    return (view.activity ?? []).filter(keep).map(activityRow).filter((row): row is ChatRow => row !== undefined)
      .sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
  }
  const rows: ChatRow[] = [];
  const statusText = view.status === 'running' ? '执行会话运行中' : view.status === 'stopped' ? '执行会话已停止' : view.status === 'paused' ? '执行会话已暂停' : view.status === 'interrupted' ? '执行会话已中断' : view.status === 'failed' ? '执行会话失败' : '执行会话已创建';
  const clockText = view.clock.scheduleKind === null
    ? '时钟尚未启动'
    : `每 ${view.clock.scheduleKind === 'every' ? '60 秒' : view.clock.scheduleKind} 一个 tick${view.clock.lastTickAt === null ? '' : ` · 最近 tick ${new Date(view.clock.lastTickAt).toLocaleTimeString('zh-CN', { hour12: false })}`}`;
  rows.push({ id: 'session-status', kind: 'system', time: view.clock.lastTickAt ?? 0, title: statusText, body: `${view.executors.map((entry) => entry.executorId).join(' · ')} · ${clockText}` });
  for (const item of view.inbox) {
    rows.push({
      id: `inbox:${item.actionId}`,
      kind: item.actor === 'human' ? 'user' : 'agent',
      time: item.time,
      title: describeAction(item).title,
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
      body: `${fill.fillId} · ${fill.qty} @ ${fill.price}`,
    });
  }
  const approvals = new Map<string, ChatRow>();
  for (const approval of view.approvals) {
    approvals.set(approval.actionId, {
      id: `approval:${approval.actionId}`,
      kind: 'approval',
      time: approval.deadline ?? 0,
      title: '审批',
      body: approval.order,
      actionId: approval.actionId,
    });
  }
  rows.push(...approvals.values());
  for (const row of view.reconcile) {
    rows.push({ id: `reconcile:${row.seq ?? row.executorId}`, kind: 'reconcile', time: row.seq ?? 0, title: '对账' });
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

export function ChatView({ view, mode, pageSize = 8, selectedAccountIds = [] }: ChatViewProps): ReactElement {
  const rows = buildChatRows(view, selectedAccountIds);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const scroll = useRef<HTMLElement>(null);
  useEffect(() => { setVisibleCount(pageSize); }, [mode, pageSize]);
  const visible = rows.slice(-visibleCount);
  return (
    <section ref={scroll} className="dsh-invest-executor-session-pane" data-chat data-mode={mode}
      onScroll={() => {
        if (scroll.current !== null && scroll.current.scrollTop < 32 && visibleCount < rows.length) {
          setVisibleCount((count) => Math.min(rows.length, count + pageSize));
        }
      }}>
      {visibleCount < rows.length ? (
        <button className="dsh-invest-executor-session-load-earlier" type="button" data-load-earlier onClick={() => setVisibleCount((count) => count + pageSize)}>加载更早</button>
      ) : null}
      <div className="dsh-invest-executor-session-chat-rows">
        {visible.map((row) => (
          <div key={row.id} data-chat-row data-kind={row.kind} data-align={row.kind === 'user' ? 'end' : 'start'} data-density={mode}>
            <div className="dsh-invest-executor-session-chat-bubble">
              <div className="dsh-invest-executor-session-chat-title" data-chat-title>{row.title}</div>
              {row.body === undefined || mode === 'compact' ? null : <div className="dsh-invest-executor-session-chat-body" data-chat-body>{row.body}</div>}
            </div>
            <div className="dsh-invest-executor-session-chat-aside">
              <span className="who">{row.kind === 'user' ? '我' : row.kind === 'agent' ? 'Agent' : row.kind === 'venue' ? 'Venue' : '系统'}</span>
              <span data-chat-time>{new Date(row.time).toLocaleTimeString('zh-CN', { hour12: false })}</span>
              {mode === 'detailed' ? <span>{row.id}</span> : null}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
