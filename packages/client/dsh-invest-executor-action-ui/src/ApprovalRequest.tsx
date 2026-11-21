import type { ApprovalView } from 'dsh-invest-executor-api';
import { useEffect, useState, type KeyboardEvent, type ReactElement } from 'react';
import { executorTargetLabel, formatRemainingMs, humanizeOrder } from './describe.ts';
import { LOCAL_TRANSLATE, type Translate } from './i18n.ts';

export type ApprovalPolicy = 'auto-reject' | 'auto-accept' | 'agent';

export interface ApprovalRequestProps {
  readonly t?: Translate;
  readonly view: ApprovalView;
  onDecide(outcome: 'approved' | 'rejected'): void;
  readonly busy?: boolean;
  readonly policy?: ApprovalPolicy;
  onPolicyChange?(policy: ApprovalPolicy): void;
  onSimulateTimeout?(): void;
}

const POLICY_KEY: Readonly<Record<ApprovalPolicy, string>> = {
  'auto-reject': 'executor.approval.policy.autoReject',
  'auto-accept': 'executor.approval.policy.autoAccept',
  agent: 'executor.approval.policy.agent',
};
const STATUS_KEY: Readonly<Record<'approved' | 'rejected' | 'timeout', string>> = {
  approved: 'executor.approval.status.approved',
  rejected: 'executor.approval.status.rejected',
  timeout: 'executor.approval.status.timeout',
};

const POLICY_ATTR: Readonly<Record<ApprovalPolicy, string>> = {
  'auto-reject': 'reject', 'auto-accept': 'accept', agent: 'agent',
};

function targetText(t: Translate, view: ApprovalView): string {
  return executorTargetLabel(t, view.target);
}

export function ApprovalRequest(props: ApprovalRequestProps): ReactElement {
  const { t = LOCAL_TRANSLATE, view, onDecide, busy, policy, onPolicyChange, onSimulateTimeout } = props;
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
        <b className="dsh-invest-executor-action-approval-title">{t('executor.approval.title')}</b>
        <span className="dsh-invest-executor-action-pill" data-approval-status>{decided ? t(STATUS_KEY[view.outcome!]) : t('executor.approval.status.pending')}</span>
      </div>
      <div className="dsh-invest-executor-action-approval-grid">
        <span>{t('executor.approval.executor')}</span><b>{targetText(t, view)}</b>
        {view.order === undefined || view.order === '' ? null : <><span>{t('executor.approval.order')}</span><b data-approval-order>{humanizeOrder(t, view.order)}</b></>}
        {view.notional === undefined || view.notional === '' ? null : <><span>{t('executor.approval.notional')}</span><b>{view.notional}</b></>}
      </div>
      {view.reason === undefined || view.reason === '' ? null : (
        <p className="dsh-invest-executor-action-approval-reason" data-approval-reason>{view.reason}</p>
      )}
      {decided ? (
        <p className="dsh-invest-executor-action-approval-result" data-approval-result>
          {t(STATUS_KEY[view.outcome!])} · {view.decidedBy ?? '—'} · {view.decisionSource ?? '—'}
        </p>
      ) : (
        <>
          <div className="dsh-invest-executor-action-approval-timeout">
            <span>{t('executor.approval.timeout')}</span>
            <b data-approval-countdown>{t('executor.approval.remaining', { time: formatRemainingMs(view.remainingMs) })}</b>
            <span className="dsh-invest-executor-action-sep" aria-hidden="true">·</span>
            <span>{t('executor.approval.onTimeoutPrefix')} <b data-approval-policy-line>{t(POLICY_KEY[effective])}</b></span>
            {onSimulateTimeout === undefined ? null : (
              <button className="dsh-invest-executor-action-timeout-now" type="button" data-approval-timeout-now onClick={onSimulateTimeout}>{t('executor.approval.simulateTimeout')}</button>
            )}
          </div>
          <div className="dsh-invest-executor-action-approval-policy" role="group" aria-label={t('executor.approval.policyGroup')}>
            {(Object.keys(POLICY_KEY) as ApprovalPolicy[]).map((item) => (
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
                {t(POLICY_KEY[item])}
              </button>
            ))}
          </div>
          <div className="dsh-invest-executor-action-approval-actions">
            <button className="dsh-invest-executor-action-button" type="button" data-approval-action="reject" disabled={disabled} onClick={() => decide('rejected')}>{t('executor.approval.reject')}</button>
            <button className="dsh-invest-executor-action-button dsh-invest-executor-action-button-primary" type="button" data-approval-action="allow" disabled={disabled} onClick={() => decide('approved')}>{t('executor.approval.approveOnce')}</button>
          </div>
        </>
      )}
    </section>
  );
}
