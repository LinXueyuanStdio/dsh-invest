import type { ReconcileView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';

export interface ReconcileThreadProps {
  readonly view: ReconcileView;
}

const STATUS: Readonly<Record<ReconcileView['status'], string>> = {
  started: '对账开始', drift: '发现差异', assigned: 'Agent 处理中', resolved: '已恢复', failed: '对账失败',
};

export function ReconcileThread({ view }: ReconcileThreadProps): ReactElement {
  return (
    <section className="dsh-invest-executor-action-reconcile-thread" data-reconcile-thread data-status={view.status}>
      <div className="dsh-invest-executor-action-reconcile-head">
        <span className="dsh-invest-executor-action-pill" data-reconcile-status>{STATUS[view.status]}</span>
        {view.source === 'external' ? <span className="dsh-invest-executor-action-warn" data-reconcile-source>外部成交</span> : null}
        {view.resolvedBy === undefined ? null : <span className="dsh-invest-executor-action-meta" data-reconcile-by>处理人 {view.resolvedBy}</span>}
      </div>
      <table className="dsh-invest-executor-action-diff" data-reconcile-diff>
        <caption>{view.executorId} · {view.accountId}</caption>
        <thead>
          <tr><th>字段</th><th>本地</th><th>交易所</th></tr>
        </thead>
        <tbody>
          {view.diff.length === 0 ? (
            <tr><td colSpan={3}>无差异</td></tr>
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
