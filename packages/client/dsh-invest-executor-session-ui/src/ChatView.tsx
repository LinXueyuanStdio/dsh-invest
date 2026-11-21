import { describeAction } from 'dsh-invest-executor-action-ui';
import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import { useEffect, useState, type ReactElement } from 'react';
import type { ChatMode } from './state.ts';

export interface ChatRow {
  readonly id: string;
  readonly kind: 'user' | 'agent' | 'venue' | 'system' | 'approval' | 'reconcile';
  readonly time: number;
  readonly title: string;
  readonly body?: string;
  readonly actionId?: string;
}

export function buildChatRows(view: ExecutorSessionView): readonly ChatRow[] {
  const rows: ChatRow[] = [];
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
}

export function ChatView({ view, mode, pageSize = 8 }: ChatViewProps): ReactElement {
  const rows = buildChatRows(view);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  useEffect(() => { setVisibleCount(pageSize); }, [mode, pageSize]);
  const visible = rows.slice(-visibleCount);
  return (
    <section className="dsh-invest-executor-session-pane" data-chat data-mode={mode}>
      {visibleCount < rows.length ? (
        <button className="dsh-invest-executor-session-load-earlier" type="button" data-load-earlier onClick={() => setVisibleCount((count) => count + pageSize)}>加载更早</button>
      ) : null}
      <div className="dsh-invest-executor-session-chat-rows">
        {visible.map((row) => (
          <div key={row.id} data-chat-row data-kind={row.kind} data-align={row.kind === 'user' ? 'end' : 'start'}>
            <div className="dsh-invest-executor-session-chat-bubble">
              <div className="dsh-invest-executor-session-chat-meta" data-chat-time>{new Date(row.time).toLocaleTimeString('zh-CN', { hour12: false })} · {row.kind}</div>
              <div className="dsh-invest-executor-session-chat-title" data-chat-title>{row.title}</div>
              {row.body === undefined ? null : <div className="dsh-invest-executor-session-chat-body" data-chat-body>{row.body}</div>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
