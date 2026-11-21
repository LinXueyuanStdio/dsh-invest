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
        {(view.activity.length > 0 ? view.activity : view.inbox.map((item) => ({ seq: item.time, time: item.time, type: item.name, data: item }))).map((item) => (
          <li key={String(item.seq)} data-trajectory-row>
            <span>{item.seq}</span>
            <span>{new Date(item.time).toLocaleTimeString('zh-CN', { hour12: false })}</span>
            <strong>{item.type}</strong>
            <span>{JSON.stringify(item.data).slice(0, 120)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
