/**
 * 策略详情:第一行 Runs,下面是 GitHub 式文件区,右侧 About/Configuration。
 *
 * `strategy.md` 在当前核心还没有存储位置,所以这里显示「尚未落盘」而不是编一段
 * 假 markdown 或给一个看似可编辑的空文件。
 *
 * @module dsh-invest/client/components/strategy-detail
 */

import { useEffect, useState, type ReactElement } from 'react';
import { FileText, Folder } from 'lucide-react';
import type { Translate } from '../i18n.ts';
import type { StrategyView } from '../trading-workspace.ts';
import type { TradingApi } from '../trading-api.ts';

/** 详情入参。 */
export interface StrategyDetailProps {
  readonly t: Translate;
  readonly strategy: StrategyView;
  readonly onOpenRun: (runId: string) => void;
  readonly onRunStrategy: () => void;
  readonly onBack: () => void;
  readonly api?: TradingApi;
}

/** 日期只到天。 */
function dateOf(value: number): string {
  return new Date(value).toISOString().slice(0, 10);
}

/**
 * 策略详情。
 * @param props - 见 {@link StrategyDetailProps}。
 * @returns 详情页面。
 */
export function StrategyDetail({ t, strategy, onOpenRun, api }: StrategyDetailProps): ReactElement {
  const [document, setDocument] = useState<{ markdown: string; path: string } | undefined>(undefined);
  const [documentError, setDocumentError] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (api?.readStrategyDocument === undefined) { setDocument(undefined); return undefined; }
    let cancelled = false;
    void api.readStrategyDocument(strategy.id).then((next) => {
      if (!cancelled) { setDocument(next); setDocumentError(undefined); }
    }).catch((caught: unknown) => {
      if (!cancelled) setDocumentError(caught instanceof Error ? caught.message : String(caught));
    });
    return () => { cancelled = true; };
  }, [api, strategy.id]);
  const riskModes = [...new Set(strategy.runs.map((run) => run.riskMode))];
  return (
    <div className="dsh-invest-strategy-detail">
      <section className="dsh-invest-strategy-card">
        <div className="dsh-invest-strategy-card-head">
          <span className="dsh-invest-strategy-card-title">{t('trading.runs')}</span>
          <span className="dsh-invest-strategy-card-count">{strategy.runs.length}</span>
        </div>
        {strategy.runs.length === 0 ? <p className="dsh-invest-strategy-empty">{t('trading.runs.empty')}</p> : (
          <div className="dsh-invest-strategy-table-wrap">
            <table className="dsh-invest-strategy-table">
              <thead><tr><th data-col="name">Run</th><th data-col="status">Status</th><th data-col="started">Started</th><th data-col="risk">Risk</th></tr></thead>
              <tbody>
                {strategy.runs.map((run) => (
                  <tr key={run.id} className="dsh-invest-strategy-row">
                    <td data-col="name"><button type="button" className="dsh-invest-strategy-link" data-testid={`detail-run-${run.id}`} onClick={() => { onOpenRun(run.id); }}>{run.name}</button></td>
                    <td data-col="status">{t(`trading.run.status.${run.status}`)}</td>
                    <td data-col="started">{run.startedAt === undefined ? '—' : dateOf(run.startedAt)}</td>
                    <td data-col="risk">{t(run.riskMode === 'human-approval' ? 'trading.risk.human' : 'trading.risk.autonomous')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="dsh-invest-strategy-github">
        <div className="dsh-invest-strategy-files">
          <section className="dsh-invest-strategy-card">
            <div className="dsh-invest-strategy-repo-bar"><Folder size={11} aria-hidden="true" /><span>{strategy.slug}</span><span className="dsh-invest-strategy-tag">main</span></div>
            <div className="dsh-invest-strategy-file-row"><Folder size={11} aria-hidden="true" /><span>runs/</span><span>{strategy.runs.length} runs</span></div>
            <div className="dsh-invest-strategy-file-row"><FileText size={11} aria-hidden="true" /><span>strategy.md</span><span>—</span></div>
          </section>
          <section className="dsh-invest-strategy-card">
            <div className="dsh-invest-strategy-card-head"><FileText size={11} aria-hidden="true" /><span className="dsh-invest-strategy-card-title">strategy.md</span></div>
            {document === undefined ? <p className="dsh-invest-strategy-unavailable">{documentError ?? t('trading.files.unavailable')}</p> : <pre className="dsh-invest-strategy-markdown">{document.markdown}</pre>}
          </section>
        </div>
        <aside className="dsh-invest-strategy-about">
          <section className="dsh-invest-strategy-card">
            <div className="dsh-invest-strategy-card-head"><span className="dsh-invest-strategy-card-title">{t('trading.about')}</span></div>
            <div className="dsh-invest-strategy-about-body">
              <strong>{strategy.name}</strong>
              <small>{strategy.slug} · {strategy.runs.length} runs</small>
              <dl>
                <div><dt>{t('trading.strategy.dataProviders')}</dt><dd>{strategy.dataProviderIds.length === 0 ? '—' : strategy.dataProviderIds.join(', ')}</dd></div>
                <div><dt>{t('trading.strategy.riskMode')}</dt><dd>{riskModes.length === 0 ? '—' : riskModes.map((mode) => t(mode === 'human-approval' ? 'trading.risk.human' : 'trading.risk.autonomous')).join(' / ')}</dd></div>
              </dl>
            </div>
          </section>
          <section className="dsh-invest-strategy-card">
            <div className="dsh-invest-strategy-card-head"><span className="dsh-invest-strategy-card-title">{t('trading.configuration')}</span></div>
            <div className="dsh-invest-strategy-about-body">
              {strategy.accounts.length === 0 ? <p className="dsh-invest-strategy-unavailable">{t('trading.strategy.noAccounts')}</p> : (
                <ul className="dsh-invest-strategy-account-list">
                  {strategy.accounts.map((account) => <li key={account.id}>{account.label}</li>)}
                </ul>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
