import type { InboxView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';
import { describeAction } from './describe.ts';

export type ActionCardDensity = 'detailed' | 'balanced' | 'compact';

export interface ActionCardProps {
  readonly action: InboxView;
  readonly density?: ActionCardDensity;
  onOpenTarget?(): void;
}

function resultLine(action: InboxView): string {
  if (action.status === 'pending') return '待处理';
  if (action.status === 'claimed') return '处理中';
  if (action.result === 'accepted') return '已受理';
  if (action.result === 'rejected') return action.rationale === undefined ? '已拒绝' : `已拒绝 · ${action.rationale}`;
  if (action.result === 'unknown') return '状态未知 · 待对账';
  return '已结算';
}

export function ActionCard({ action, density = 'balanced', onOpenTarget }: ActionCardProps): ReactElement {
  const description = describeAction(action);
  return (
    <article className="dsh-invest-executor-action-card" data-action-card data-status={action.status}>
      <header className="dsh-invest-executor-action-head">
        <span data-action-actor>{description.actorLabel}</span>
        <h3 data-action-title>{description.title}</h3>
        <span data-action-status>{resultLine(action)}</span>
      </header>
      {density === 'compact' ? null : (
        <p data-action-target>{description.targetLabel} · {description.ownerLabel}</p>
      )}
      {action.rationale === undefined ? null : <p data-action-rationale>{action.rationale}</p>}
      <p data-action-result>{resultLine(action)}</p>
      {action.target.kind === 'executor' && onOpenTarget !== undefined ? (
        <button type="button" data-open-target onClick={onOpenTarget}>查看标的</button>
      ) : null}
      {density === 'detailed' ? (
        <details>
          <summary>原始动作</summary>
          <code>{action.name}</code>
          <span> · {action.mode}/{action.kind} · {action.time}</span>
        </details>
      ) : null}
    </article>
  );
}
