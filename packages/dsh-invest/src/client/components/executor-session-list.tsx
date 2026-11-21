/**
 * 策略详情里的「执行会话」清单：只读 JSONL 会话（session.v1.jsonl）。
 *
 * 与旧的 Runs 表分开是迁移期的刻意选择：旧表还有回测/迁移前的记录，仍然读旧
 * runtime；这张表只列新执行会话，点开走新页面。等旧表退役后再合并。
 *
 * @module dsh-invest/client/components/executor-session-list
 */

import { useEffect, useState, type ReactElement } from 'react';
import type { ExecutorSessionSummaryView } from 'dsh-invest-executor-api';
import { listExecutorSessions } from '../executor-session-api.ts';
import type { Translate } from '../i18n.ts';

export interface ExecutorSessionListProps {
  readonly t: Translate;
  readonly strategyId: string;
  onOpen(executorSessionId: string, title?: string): void;
  /** 轮询间隔；缺省 5s。测试传 0 关闭。 */
  readonly pollMs?: number;
}

export function ExecutorSessionList({ t, strategyId, onOpen, pollMs = 5_000 }: ExecutorSessionListProps): ReactElement {
  const [rows, setRows] = useState<readonly ExecutorSessionSummaryView[]>([]);
  const [error, setError] = useState<string | undefined>(undefined);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = (): void => {
      listExecutorSessions()
        .then((all) => {
          if (!alive) return;
          setRows(all.filter((row) => row.strategyId === strategyId));
          setError(undefined);
        })
        .catch((reason: unknown) => {
          if (alive) setError(reason instanceof Error ? reason.message : String(reason));
        });
    };
    load();
    if (pollMs <= 0) return () => { alive = false; };
    const timer = setInterval(load, pollMs);
    return () => { alive = false; clearInterval(timer); };
  }, [strategyId, pollMs, nonce]);

  return (
    <section className="dsh-invest-executor-session-list" data-executor-session-list>
      <header className="dsh-invest-executor-session-list-head">
        <b>{t('trading.sessions.new')}</b>
        <span className="dsh-invest-executor-session-list-count">{rows.length}</span>
        <small>{t('trading.sessions.newHint')}</small>
        <button type="button" className="dsh-invest-executor-session-list-refresh" data-refresh onClick={() => setNonce((value) => value + 1)}>
          {t('trading.sessions.refresh')}
        </button>
      </header>
      {error === undefined ? null : <p className="dsh-invest-executor-session-list-error" role="status">{error}</p>}
      {rows.length === 0 && error === undefined ? <p className="dsh-invest-executor-session-list-empty">{t('trading.sessions.newEmpty')}</p> : null}
      {rows.length === 0 ? null : (
        <ul className="dsh-invest-executor-session-list-rows">
          {rows.map((row) => (
            <li key={row.executorSessionId} className="dsh-invest-executor-session-list-row" data-executor-session-row>
              <button type="button" className="dsh-invest-executor-session-row-main" data-executor-session-open={row.executorSessionId} onClick={() => onOpen(row.executorSessionId, row.title)}>
                <span className="dsh-invest-executor-session-row-title">{row.title ?? row.executorSessionId}</span>
                <span className="dsh-invest-executor-session-row-meta">
                  <span className="dsh-invest-executor-session-row-status" data-status={row.status}>
                    {t(`trading.session.status.${row.status ?? 'created'}`)}
                  </span>
                  <span>{new Date(row.createdAt).toLocaleString(t.locale === 'en' ? 'en-US' : 'zh-CN', { dateStyle: 'short', timeStyle: 'short' })}</span>
                </span>
              </button>
              <button type="button" className="dsh-invest-executor-session-row-open" data-open onClick={() => onOpen(row.executorSessionId, row.title)}>
                {t('trading.session.open')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
