/**
 * 策略详情:第一行 Runs,下面是 GitHub 式文件区,右侧 About/Configuration。
 *
 * `strategy.md` 的读取分三态:没有读取接口(尚未落盘)、读取中、读取失败可重试。
 * 三态必须彼此可辨 —— 把「读不到」画成空白正文,会让人以为策略正文就是空的;
 * 把「还在读」也画成空白,则连「该不该等」都回答不了。
 *
 * @module dsh-invest/client/components/strategy-detail
 */

import { useEffect, useState, type ReactElement } from 'react';
import { FileText, Folder } from 'lucide-react';
import type { RunStatus, RunSummary } from '../../shared/trading/index.ts';
import { pluralKey, type Translate } from '../i18n.ts';
import { latestRunOf, type StrategyView } from '../trading-workspace.ts';
import type { TradingApi } from '../trading-api.ts';
import { durationOf, formatDate, formatMoney, formatPct, formatSignedMoney, pnlTone } from '../trading-format.ts';
import { StatusPill } from './status-pill.tsx';

/** 缺失数据的占位符。 */
const MISSING = '—';

/** `strategy.md` 的读取状态。 */
type DocumentState =
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly path: string; readonly markdown: string }
  | { readonly kind: 'error'; readonly message: string };

/** 详情入参。 */
export interface StrategyDetailProps {
  readonly t: Translate;
  readonly strategy: StrategyView;
  readonly onOpenRun: (runId: string) => void;
  readonly onRunStrategy: () => void;
  readonly onBack: () => void;
  readonly api?: TradingApi;
  /**
   * Run 聚合指标,键是 runId。
   *
   * 刻意是可选的外部入参而不是在本组件里读:`TradingState` 不含聚合,详情页只负责
   * 「有就画、没有就写 —」。上层(Task 4 的页面)负责何时去读。
   */
  readonly summaries?: Readonly<Record<string, RunSummary>>;
  /** 日期渲染用的语言标签;缺省时用 ISO 日期。 */
  readonly locale?: string;
}

/** 风险模式文案。 */
function riskLabel(t: Translate, mode: string): string {
  return t(mode === 'human-approval' ? 'trading.risk.human' : 'trading.risk.autonomous');
}

/**
 * 策略详情。
 * @param props - 见 {@link StrategyDetailProps}。
 * @returns 详情页面。
 */
export function StrategyDetail({ t, strategy, onOpenRun, api, summaries, locale }: StrategyDetailProps): ReactElement {
  const [document, setDocument] = useState<DocumentState>(
    () => api?.readStrategyDocument === undefined ? { kind: 'unavailable' } : { kind: 'loading' },
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const reader = api?.readStrategyDocument;
    if (reader === undefined) {
      setDocument({ kind: 'unavailable' });
      return undefined;
    }
    let cancelled = false;
    // 重试时先把上一次的错误收起来:否则用户点了重试,看到的还是那条旧错误。
    setDocument((current) => current.kind === 'loading' ? current : { kind: 'loading' });
    void reader.call(api, strategy.id).then((next) => {
      if (!cancelled) setDocument({ kind: 'ready', path: next.path, markdown: next.markdown });
    }).catch((caught: unknown) => {
      if (!cancelled) setDocument({ kind: 'error', message: caught instanceof Error ? caught.message : String(caught) });
    });
    return () => { cancelled = true; };
  }, [api, strategy.id, attempt]);

  const runs = strategy.runs;
  /*
   * 策略级状态 = 最新那条 Run 的状态,不是 `runs[0]`(数组顺序不是时间顺序),
   * 也不是「只要有一个在跑就算运行中」:先停止旧 Run 再新建一个,策略就是「待启动」;
   * 最新那条中断了,也不该被更早那个还在跑的 Run 盖过去。
   */
  const latestRun = latestRunOf(runs);
  const status: RunStatus = latestRun?.status ?? 'created';
  const runModes = [...new Set(runs.map((run) => run.riskMode))];
  const accountModes = [...new Set(strategy.accounts.map((account) => account.defaultRiskMode))];
  const modes = runModes.length === 0 ? accountModes : runModes;
  const risk = modes.length === 0 ? MISSING : modes.map((mode) => riskLabel(t, mode)).join(' / ');
  const description = strategy.portfolio.description;
  const tags = strategy.portfolio.tags ?? [];
  const limits = strategy.accounts.find((account) => Number.isFinite(account.limits?.maxOrderNotional))?.limits;
  const allowlist = limits?.symbolAllowlist ?? [];
  const lastRunAt = latestRun?.createdAt ?? 0;
  const mark = strategy.name.slice(0, 1).toUpperCase();

  return (
    <div className="dsh-invest-strategy-detail">
      <section className="dsh-invest-strategy-card">
        <div className="dsh-invest-card-head dsh-invest-strategy-card-head">
          <span className="dsh-invest-strategy-card-title">{t('trading.runs')}</span>
          <span className="dsh-invest-strategy-card-count">{runs.length}</span>
        </div>
        <div className="dsh-invest-strategy-table-wrap">
          <table className="dsh-invest-strategy-table">
            <thead>
              <tr>
                <th data-col="name">{t('trading.runs.name')}</th>
                <th data-col="status">{t('trading.run.status')}</th>
                <th data-col="type">{t('trading.runs.type')}</th>
                <th data-col="accounts">{t('trading.runs.account')}</th>
                <th data-col="risk">{t('trading.strategies.risk')}</th>
                <th data-col="started">{t('trading.runs.started')}</th>
                <th data-col="duration">{t('trading.runs.duration')}</th>
                <th data-col="pnl">{t('trading.metric.pnl')}</th>
                <th data-col="orders">{t('trading.runs.orders')}</th>
                <th data-col="trades">{t('trading.runs.trades')}</th>
                <th data-col="session">{t('trading.runs.session')}</th>
              </tr>
            </thead>
            <tbody>
              {runs.length === 0 ? (
                <tr><td colSpan={11} className="dsh-invest-strategy-empty">{t('trading.runs.empty')}</td></tr>
              ) : runs.map((run) => {
                const summary = summaries?.[run.id];
                const account = strategy.accounts.find((item) => item.id === run.accountId);
                return (
                  <tr
                    key={run.id}
                    className="dsh-invest-strategy-row is-clickable"
                    data-testid={`detail-run-row-${run.id}`}
                    onClick={() => { onOpenRun(run.id); }}
                  >
                    <td data-col="name">
                      <button
                        type="button"
                        className="dsh-invest-strategy-link"
                        data-testid={`detail-run-${run.id}`}
                        onClick={(event) => { event.stopPropagation(); onOpenRun(run.id); }}
                      >
                        {run.name}
                      </button>
                    </td>
                    <td data-col="status"><StatusPill status={run.status} label={t(`trading.run.status.${run.status}`)} /></td>
                    <td data-col="type">{t(`trading.mode.${run.executionMode}`)}</td>
                    <td data-col="accounts">{account?.label ?? MISSING}</td>
                    <td data-col="risk">{riskLabel(t, run.riskMode)}</td>
                    <td data-col="started">{run.startedAt === undefined ? MISSING : formatDate(run.startedAt, locale)}</td>
                    <td data-col="duration">{summary === undefined ? MISSING : durationOf(summary.durationMs)}</td>
                    <td data-col="pnl">
                      {summary === undefined ? MISSING : (
                        <span className="dsh-invest-strategy-pnl" data-tone={pnlTone(summary.pnl)}>
                          {formatSignedMoney(summary.pnl)}
                          <span className="dsh-invest-strategy-pnl-pct">{formatPct(summary.pnlPct)}</span>
                        </span>
                      )}
                    </td>
                    <td data-col="orders">{summary === undefined ? MISSING : summary.orders}</td>
                    <td data-col="trades">{summary === undefined ? MISSING : summary.trades}</td>
                    <td data-col="session">{run.sessionId === '' ? MISSING : t('trading.session.attached')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="dsh-invest-strategy-github">
        <div className="dsh-invest-strategy-files">
          <section className="dsh-invest-strategy-card">
            <div className="dsh-invest-strategy-repo-bar">
              <Folder size={11} aria-hidden="true" />
              <span>strategies/{strategy.slug}</span>
              <span className="dsh-invest-strategy-tag">main</span>
            </div>
            <div className="dsh-invest-strategy-table-wrap">
              <table className="dsh-invest-strategy-file-table">
                <thead>
                  <tr>
                    <th data-col="name">{t('trading.files.name')}</th>
                    <th data-col="description">{t('trading.files.description')}</th>
                    <th data-col="last">{t('trading.files.lastChange')}</th>
                    <th aria-label={t('trading.strategies.actions')} data-col="actions" />
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td data-col="name"><span className="dsh-invest-strategy-file-name"><Folder size={11} aria-hidden="true" />runs/</span></td>
                    <td data-col="description">{t('trading.files.runsDescription')}</td>
                    <td data-col="last">{formatDate(lastRunAt, locale)}</td>
                    <td data-col="actions" />
                  </tr>
                  <tr>
                    <td data-col="name"><span className="dsh-invest-strategy-file-name"><FileText size={11} aria-hidden="true" />strategy.md</span></td>
                    <td data-col="description">{t('trading.files.strategyDescription')}</td>
                    <td data-col="last">{formatDate(strategy.portfolio.updatedAt, locale)}</td>
                    <td data-col="actions" />
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="dsh-invest-strategy-card">
            <div className="dsh-invest-card-head dsh-invest-strategy-card-head">
              <FileText size={11} aria-hidden="true" />
              <span className="dsh-invest-strategy-card-title">strategy.md</span>
              {document.kind === 'ready' ? <span className="dsh-invest-strategy-md-path">{document.path}</span> : null}
            </div>
            {document.kind === 'ready' ? <pre className="dsh-invest-strategy-markdown">{document.markdown}</pre>
              : document.kind === 'loading' ? <p className="dsh-invest-strategy-pending" role="status">{t('trading.files.loading')}</p>
                : document.kind === 'error' ? (
                  <div className="dsh-invest-strategy-error">
                    <p className="dsh-invest-strategy-unavailable" role="alert">{t('trading.files.error', { message: document.message })}</p>
                    <button type="button" className="dsh-invest-strategy-retry" onClick={() => { setAttempt((value) => value + 1); }}>{t('trading.files.retry')}</button>
                  </div>
                ) : <p className="dsh-invest-strategy-unavailable">{t('trading.files.unavailable')}</p>}
          </section>
        </div>

        <aside className="dsh-invest-strategy-about">
          <section className="dsh-invest-strategy-card">
            <div className="dsh-invest-card-head dsh-invest-strategy-card-head">
              <span className="dsh-invest-strategy-card-title">{t('trading.about')}</span>
              {strategy.portfolio.updatedAt > 0 ? (
                <span className="dsh-invest-strategy-updated">{t('trading.strategy.updated', { date: formatDate(strategy.portfolio.updatedAt, locale) })}</span>
              ) : null}
            </div>
            <div className="dsh-invest-strategy-identity">
              <div className="dsh-invest-strategy-mark" aria-hidden="true">{mark}</div>
              <div className="dsh-invest-strategy-identity-main">
                <div className="dsh-invest-strategy-identity-title">{strategy.name}</div>
                <div className="dsh-invest-strategy-identity-sub">
                  <StatusPill status={status} label={t(`trading.run.status.${status}`)} />
                  {modes.length === 0 ? null : <span className="dsh-invest-strategy-tag">{risk}</span>}
                </div>
                <div className="dsh-invest-strategy-identity-sub">
                  <span>strategies/{strategy.slug}</span>
                  <span>{t(pluralKey('trading.strategy.runCount', runs.length), { count: runs.length })}</span>
                </div>
              </div>
            </div>
            <div className="dsh-invest-strategy-about-body">
              {description === undefined ? null : <p className="dsh-invest-strategy-about-text">{description}</p>}
              {tags.length === 0 ? null : (
                <div className="dsh-invest-strategy-about-tags dsh-invest-strategy-chips">
                  {tags.map((tag) => <span key={tag}>{tag}</span>)}
                </div>
              )}
              <div className="dsh-invest-strategy-subhead">{t('trading.configuration')}</div>
              <dl>
                <div>
                  <dt>{t('trading.strategy.dataProviders')}</dt>
                  <dd>
                    <span className="dsh-invest-strategy-chips">
                      {strategy.dataProviderIds.length === 0 ? MISSING : strategy.dataProviderIds.map((provider) => <span key={provider}>{provider}</span>)}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>{t('trading.strategy.accounts')}</dt>
                  <dd>
                    {strategy.accounts.length === 0 ? t('trading.strategy.noAccounts') : (
                      <span className="dsh-invest-strategy-chips">
                        {strategy.accounts.map((account) => <span key={account.id}>{account.label}</span>)}
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{t('trading.strategy.riskMode')}</dt>
                  <dd>
                    {risk}
                    {limits === undefined ? null : (
                      <span className="dsh-invest-strategy-limit-line">
                        {t('trading.strategy.hardLimits')} · {t('trading.strategy.hardLimitOrder', { value: formatMoney(limits.maxOrderNotional) })} · {t('trading.strategy.hardLimitDaily', { value: formatMoney(limits.maxDailyNotional) })}
                        {allowlist.length === 0 ? null : <> · {t('trading.strategy.allowlist', { list: allowlist.join(', ') })}</>}
                      </span>
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
