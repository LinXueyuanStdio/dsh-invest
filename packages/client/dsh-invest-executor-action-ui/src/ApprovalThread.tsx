import type { ApprovalView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';
import type { ActionCardDensity } from './ActionCard.tsx';
import { formatRemainingMs } from './describe.ts';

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

export function ApprovalThread({ view, density = 'balanced' }: ApprovalThreadProps): ReactElement {
  const outcome = view.outcome ?? 'pending';
  const status = STATUS[outcome];
  const order = [view.order, view.notional].filter((part): part is string => part !== undefined && part !== '').join(' · ');
  const decision = view.outcome === undefined ? null : (
    <p data-approval-decision>
      决定：{view.decidedBy ?? '—'}
      {density === 'detailed' ? ` · ${view.decisionSource ?? '—'}` : ''}
    </p>
  );
  const detail = (
    <>
      {view.reason === undefined || view.reason === '' ? null : <p data-approval-reason>{view.reason}</p>}
      <p data-approval-policy>剩余 {formatRemainingMs(view.remainingMs)} · 超时后 {view.policy}</p>
      {decision}
    </>
  );
  return (
    <section className="dsh-invest-executor-action-approval-thread" data-approval-thread data-outcome={outcome}>
      <p className="dsh-invest-approval-status" data-approval-status>{status}</p>
      <p data-approval-order>{order}</p>
      {density === 'compact' ? null : density === 'detailed' ? detail : (
        <details>
          <summary>审批详情</summary>
          {detail}
        </details>
      )}
    </section>
  );
}
