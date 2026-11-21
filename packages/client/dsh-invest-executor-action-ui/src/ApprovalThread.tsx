import type { ApprovalView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';
import type { ActionCardDensity } from './ActionCard.tsx';
import { executorTargetLabel, formatRemainingMs, humanizeOrder } from './describe.ts';
import { LOCAL_TRANSLATE, type Translate } from './i18n.ts';

export interface ApprovalThreadProps {
  readonly t?: Translate;
  readonly view: ApprovalView;
  readonly density?: ActionCardDensity;
}

const STATUS_KEY: Readonly<Record<'pending' | 'approved' | 'rejected' | 'timeout', string>> = {
  pending: 'executor.approval.status.pending',
  approved: 'executor.approval.status.approved',
  rejected: 'executor.approval.status.rejected',
  timeout: 'executor.approval.status.timeout',
};

const POLICY_KEY: Readonly<Record<string, string>> = {
  'human-approval': 'executor.approval.policy.human',
  'auto-reject': 'executor.approval.policy.autoReject',
  'auto-accept': 'executor.approval.policy.autoAccept',
  agent: 'executor.approval.policy.agent',
};

function policyLabel(t: Translate, policy: string): string {
  const key = POLICY_KEY[policy];
  return key === undefined ? t('executor.approval.policyFallback') : t(key);
}

export function ApprovalThread({ t = LOCAL_TRANSLATE, view, density = 'balanced' }: ApprovalThreadProps): ReactElement {
  const outcome = view.outcome ?? 'pending';
  const status = t(STATUS_KEY[outcome]);
  const order = [view.order === undefined ? undefined : humanizeOrder(t, view.order), view.notional].filter((part): part is string => part !== undefined && part !== '').join(' · ');
  const decision = view.outcome === undefined ? null : (
    <p className="dsh-invest-executor-action-approval-decision" data-approval-decision>
      {t('executor.approval.decision', { by: view.decidedBy ?? '—' })}
      {density === 'detailed' ? ` · ${view.decisionSource ?? '—'}` : ''}
    </p>
  );
  const detail = (
    <div className="dsh-invest-executor-action-approval-detail">
      {view.reason === undefined || view.reason === '' ? null : <p className="dsh-invest-executor-action-approval-reason" data-approval-reason>{view.reason}</p>}
      <p className="dsh-invest-executor-action-approval-policy-line" data-approval-policy>
        {t('executor.approval.policyLine', { time: formatRemainingMs(view.remainingMs), policy: policyLabel(t, view.policy) })}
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
        {executorTargetLabel(t, view.target)}
      </p>
      {density === 'compact' ? null : density === 'detailed' ? detail : (
        <details className="dsh-invest-executor-action-details">
          <summary>{t('executor.approval.details')}</summary>
          {detail}
        </details>
      )}
    </section>
  );
}
