import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';

export interface TrajectoryViewProps {
  readonly view: ExecutorSessionView;
}

export function TrajectoryView({ view }: TrajectoryViewProps): ReactElement {
  return (
    <section className="dsh-invest-executor-session-trajectory" data-trajectory>
      <header><span data-trajectory-seq>#{view.asOfSeq}</span><span>轨迹</span></header>
      <ol>
        {view.inbox.map((item) => (
          <li key={item.actionId} data-trajectory-row>
            <span>{item.time}</span>
            <strong>{item.name}</strong>
            <span>{item.target.kind === 'executor' ? item.target.executorId : 'compose'}</span>
            <span>{item.admission}</span>
            <span>{item.status}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
