import type { ApprovalView } from 'dsh-invest-executor-api';
import { useState, type ReactElement } from 'react';
import { formatRemainingMs } from './describe.ts';

export type ApprovalPolicy = 'auto-reject' | 'auto-accept' | 'agent';

export interface ApprovalRequestProps {
  readonly view: ApprovalView;
  onDecide(outcome: 'approved' | 'rejected'): void;
  readonly busy?: boolean;
  readonly policy?: ApprovalPolicy;
  onPolicyChange?(policy: ApprovalPolicy): void;
  onSimulateTimeout?(): void;
}

const POLICY_LABEL: Readonly<Record<ApprovalPolicy, string>> = {
  'auto-reject': '自动拒绝', 'auto-accept': '自动接受', agent: 'Agent 审批',
};
const STATUS: Readonly<Record<'approved' | 'rejected' | 'timeout', string>> = {
  approved: '已批准', rejected: '已拒绝', timeout: '已超时（自动处理）',
};

export function ApprovalRequest(props: ApprovalRequestProps): ReactElement {
  const { view, onDecide, busy, policy, onPolicyChange, onSimulateTimeout } = props;
  const [draftPolicy, setDraftPolicy] = useState<ApprovalPolicy>(policy ?? 'auto-reject');
  const effective = policy ?? draftPolicy;
  const decided = view.outcome !== undefined;
  const disabled = busy === true || decided;
  return (
    <section className="dsh-invest-executor-action-approval-panel" data-approval-panel data-outcome={view.outcome ?? 'pending'}>
      <p data-approval-status>{decided ? STATUS[view.outcome!] : '待审批'}</p>
      <p data-approval-order>{[view.order, view.notional].filter((part) => part !== undefined && part !== '').join(' · ')}</p>
      {view.reason === undefined ? null : <p data-approval-reason>{view.reason}</p>}
      {decided ? (
        <p data-approval-result>{STATUS[view.outcome!]} · {view.decidedBy ?? '—'} · {view.decisionSource ?? '—'}</p>
      ) : (
        <>
          <p data-approval-countdown>剩余 {formatRemainingMs(view.remainingMs)}</p>
          <div className="dsh-invest-executor-action-approval-actions">
            <button type="button" data-approval-action="reject" disabled={disabled} onClick={() => onDecide('rejected')}>拒绝</button>
            <button type="button" data-approval-action="allow" disabled={disabled} onClick={() => onDecide('approved')}>批准</button>
          </div>
        </>
      )}
      <p data-approval-policy-line>超时后 {POLICY_LABEL[effective]}</p>
      {onPolicyChange === undefined || decided ? null : (
        <div className="dsh-invest-executor-action-approval-policy">
          {(Object.keys(POLICY_LABEL) as ApprovalPolicy[]).map((item) => (
            <button key={item} type="button" data-approval-policy={item === 'auto-reject' ? 'reject' : item === 'auto-accept' ? 'accept' : 'agent'}
              aria-pressed={effective === item} onClick={() => { onPolicyChange(item); }}>
              {POLICY_LABEL[item]}
            </button>
          ))}
        </div>
      )}
      {onSimulateTimeout === undefined || decided ? null : (
        <button type="button" data-approval-timeout-now onClick={onSimulateTimeout}>模拟超时</button>
      )}
    </section>
  );
}
