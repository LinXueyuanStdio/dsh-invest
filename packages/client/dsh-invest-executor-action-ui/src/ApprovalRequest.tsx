import type { ApprovalView } from 'dsh-invest-executor-api';
import { useEffect, useState, type KeyboardEvent, type ReactElement } from 'react';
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

const POLICY_ATTR: Readonly<Record<ApprovalPolicy, string>> = {
  'auto-reject': 'reject', 'auto-accept': 'accept', agent: 'agent',
};

function targetText(view: ApprovalView): string {
  if (view.target.kind !== 'executor') return '组合会话';
  return `${view.target.executorId} · ${view.target.accountId}`;
}

export function ApprovalRequest(props: ApprovalRequestProps): ReactElement {
  const { view, onDecide, busy, policy, onPolicyChange, onSimulateTimeout } = props;
  const effective = policy ?? 'auto-reject';
  const decided = view.outcome !== undefined;
  const [answered, setAnswered] = useState(false);
  useEffect(() => { if (busy !== true) setAnswered(false); }, [busy]);
  const disabled = busy === true || decided || answered;
  const decide = (outcome: 'approved' | 'rejected'): void => {
    if (disabled) return;
    setAnswered(true);
    onDecide(outcome);
  };
  const keydown = (event: KeyboardEvent<HTMLElement>): void => {
    const element = event.target as Element;
    if (event.defaultPrevented || !event.currentTarget.contains(document.activeElement)
      || element.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') !== null) return;
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    if (event.key === 'Enter' && element.closest('button, a[href], [role="button"]') !== null) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || event.nativeEvent.isComposing) return;
    decide(event.key === 'Enter' ? 'approved' : 'rejected');
  };
  return (
    <section className="dsh-invest-executor-action-approval-panel" data-approval-panel data-outcome={view.outcome ?? 'pending'} aria-busy={disabled} tabIndex={0} onKeyDown={keydown}>
      <div className="dsh-invest-executor-action-approval-head">
        <span className="dsh-invest-executor-action-warning-dot" aria-hidden="true" />
        <b className="dsh-invest-executor-action-approval-title">批准这笔订单？</b>
        <span className="dsh-invest-executor-action-pill" data-approval-status>{decided ? STATUS[view.outcome!] : '待审批'}</span>
      </div>
      <div className="dsh-invest-executor-action-approval-grid">
        <span>执行器</span><b>{targetText(view)}</b>
        {view.order === undefined || view.order === '' ? null : <><span>订单</span><b data-approval-order>{view.order}</b></>}
        {view.notional === undefined || view.notional === '' ? null : <><span>名义金额</span><b>{view.notional}</b></>}
      </div>
      {view.reason === undefined || view.reason === '' ? null : (
        <p className="dsh-invest-executor-action-approval-reason" data-approval-reason>{view.reason}</p>
      )}
      {decided ? (
        <p className="dsh-invest-executor-action-approval-result" data-approval-result>
          {STATUS[view.outcome!]} · {view.decidedBy ?? '—'} · {view.decisionSource ?? '—'}
        </p>
      ) : (
        <>
          <div className="dsh-invest-executor-action-approval-timeout">
            <span>审批超时</span>
            <b data-approval-countdown>剩余 {formatRemainingMs(view.remainingMs)}</b>
            <span className="dsh-invest-executor-action-sep" aria-hidden="true">·</span>
            <span>超时后 <b data-approval-policy-line>{POLICY_LABEL[effective]}</b></span>
            {onSimulateTimeout === undefined ? null : (
              <button className="dsh-invest-executor-action-timeout-now" type="button" data-approval-timeout-now onClick={onSimulateTimeout}>模拟超时</button>
            )}
          </div>
          <div className="dsh-invest-executor-action-approval-policy" role="group" aria-label="审批超时策略">
            {(Object.keys(POLICY_LABEL) as ApprovalPolicy[]).map((item) => (
              <button
                key={item}
                type="button"
                data-approval-policy={POLICY_ATTR[item]}
                aria-pressed={effective === item}
                disabled={onPolicyChange === undefined}
                onClick={() => {
                  if (onPolicyChange === undefined) return;
                  onPolicyChange(item);
                }}
              >
                {POLICY_LABEL[item]}
              </button>
            ))}
          </div>
          <div className="dsh-invest-executor-action-approval-actions">
            <button className="dsh-invest-executor-action-button" type="button" data-approval-action="reject" disabled={disabled} onClick={() => decide('rejected')}>拒绝</button>
            <button className="dsh-invest-executor-action-button dsh-invest-executor-action-button-primary" type="button" data-approval-action="allow" disabled={disabled} onClick={() => decide('approved')}>批准本次</button>
          </div>
        </>
      )}
    </section>
  );
}
