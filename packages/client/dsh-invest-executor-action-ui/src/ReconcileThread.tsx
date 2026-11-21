import type { ReconcileView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';
import { LOCAL_TRANSLATE, type Translate } from './i18n.ts';

export interface ReconcileThreadProps {
  readonly t?: Translate;
  readonly view: ReconcileView;
}

const STATUS_KEY: Readonly<Record<ReconcileView['status'], string>> = {
  started: 'executor.reconcile.status.started',
  drift: 'executor.reconcile.status.drift',
  assigned: 'executor.reconcile.status.assigned',
  resolved: 'executor.reconcile.status.resolved',
  finished: 'executor.reconcile.status.finished',
  failed: 'executor.reconcile.status.failed',
};

export function ReconcileThread({ t = LOCAL_TRANSLATE, view }: ReconcileThreadProps): ReactElement {
  return (
    <section className="dsh-invest-executor-action-reconcile-thread" data-reconcile-thread data-status={view.status}>
      <div className="dsh-invest-executor-action-reconcile-head">
        <span className="dsh-invest-executor-action-pill" data-reconcile-status>{t(STATUS_KEY[view.status])}</span>
        {view.source === 'external' ? <span className="dsh-invest-executor-action-warn" data-reconcile-source>{t('executor.reconcile.source.external')}</span> : null}
        {view.resolvedBy === undefined ? null : <span className="dsh-invest-executor-action-meta" data-reconcile-by>{t('executor.reconcile.resolvedBy', { by: view.resolvedBy })}</span>}
      </div>
      <table className="dsh-invest-executor-action-diff" data-reconcile-diff>
        <caption>{view.executorId} · {view.accountId}</caption>
        <thead>
          <tr><th>{t('executor.reconcile.field')}</th><th>{t('executor.reconcile.local')}</th><th>{t('executor.reconcile.external')}</th></tr>
        </thead>
        <tbody>
          {view.diff.length === 0 ? (
            <tr><td colSpan={3}>{t('executor.reconcile.noDiff')}</td></tr>
          ) : view.diff.map((entry) => (
            <tr key={entry.field}>
              <td>{entry.field}</td>
              <td>{entry.local}</td>
              <td>{entry.external}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
