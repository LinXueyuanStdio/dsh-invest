import type { ApprovalView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';
import type { ActionCardDensity } from './ActionCard.tsx';
import { executorTargetLabel, formatRemainingMs, humanizeOrder } from './describe.ts';

export interface ApprovalThreadProps {
  readonly view: ApprovalView;
  readonly density?: ActionCardDensity;
}

const STATUS: Readonly<Record<'pending' | 'approved' | 'rejected' | 'timeout', string>> = {
  pending: '待审批',
  approved: '已批准',
  rejected: '已拒绝',
  timeout: '已超时（自动处理）',
};

const POLICY_LABEL: Readonly<Record<string, string>> = {
  'human-approval': '人工审批',
  'auto-reject': '自动拒绝',
  'auto-accept': '自动接受',
  agent: 'Agent 审批',
};

export function ApprovalThread({ view, density = 'balanced' }: ApprovalThreadProps): ReactElement {
  const outcome = view.outcome ?? 'pending';
  const status = STATUS[outcome];
  const order = [view.order === undefined ? undefined : humanizeOrder(view.order), view.notional].filter((part): part is string => part !== undefined && part !== '').join(' · ');
  const decision = view.outcome === undefined ? null : (
    <p className="dsh-invest-executor-action-approval-decision" data-approval-decision>
      决定：{view.decidedBy ?? '—'}
      {density === 'detailed' ? ` · ${view.decisionSource ?? '—'}` : ''}
    </p>
  );
  const detail = (
    <div className="dsh-invest-executor-action-approval-detail">
      {view.reason === undefined || view.reason === '' ? null : <p className="dsh-invest-executor-action-approval-reason" data-approval-reason>{view.reason}</p>}
      <p className="dsh-invest-executor-action-approval-policy-line" data-approval-policy>
        剩余 {formatRemainingMs(view.remainingMs)} · 超时后 {POLICY_LABEL[view.policy] ?? '按设置处理'}
      </p>
      {decision}
    </div>
  );
  return (
    <section className="dsh-invest-executor-action-approval-thread" data-approval-thread data-outcome={outcome}>
      <div className="dsh-invest-executor-action-approval-thread-head">
        <span className="dsh-invest-executor-action-pill" data-approval-status>{status}</span>
        {order === '' ? null : <span className="dsh-invest-executor-action-approval-order" data-approval-order>{order}</span>}
      </div>
      <p className="dsh-invest-executor-action-approval-meta">
        {executorTargetLabel(view.target)}
      </p>
      {density === 'compact' ? null : density === 'detailed' ? detail : (
        <details className="dsh-invest-executor-action-details">
          <summary>审批详情</summary>
          {detail}
        </details>
      )}
    </section>
  );
}
