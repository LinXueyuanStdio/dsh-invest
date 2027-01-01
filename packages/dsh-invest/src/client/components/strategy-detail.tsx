/**
 * 策略详情:第一行 Runs,下面是 GitHub 式文件区,右侧 About/Configuration。
 *
 * `strategy.md` 的读取分三态:没有读取接口(尚未落盘)、读取中、读取失败可重试。
 * 三态必须彼此可辨 —— 把「读不到」画成空白正文,会让人以为策略正文就是空的;
 * 把「还在读」也画成空白,则连「该不该等」都回答不了。
 *
 * Runs 表的工具条与列表页用同一套原语:每个按钮都真的做事,搜索/过滤/排序/
 * 日期范围/列设置/刷新/导出/更多都在标题行右侧;窄面板下只丢「之后才看」的列,
 * 导航列(Executor Session/状态/账户)不丢。
 *
 * @module dsh-invest/client/components/strategy-detail
 */

import { useEffect, useId, useState, type ReactElement } from 'react';
import { TabList } from 'dsh-invest-ui-primitives';
import { FileText, Folder } from 'lucide-react';
import { StrategySessions, riskLabel } from './strategy-sessions.tsx';
import { instrumentLabelOf, riskLimitsOf, type ExecutorSessionStatus, type StrategyFileEntry } from '../../shared/trading/index.ts';
import { pluralKey, type Translate } from '../i18n.ts';
import { latestExecutorSessionOf, strategyAccountLabels, type StrategyView } from '../trading-workspace.ts';
import type { TradingApi } from '../trading-api.ts';
import { formatDate, formatMoney, strategySourceLabels } from '../trading-format.ts';
import { StatusPill } from './status-pill.tsx';

/** 缺失数据的占位符。 */
const MISSING = '—';

/** 策略文件表的读取状态;`fallback` 是旧 host 没有目录路由时的已知两项。 */
type FilesState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'fallback' }
  | { readonly kind: 'ready'; readonly path: string; readonly files: readonly StrategyFileEntry[] }
  | { readonly kind: 'error'; readonly message: string };

/** 文件表的一行(宿主条目与旧 host 兜底行共用同一套渲染)。 */
interface FileRow {
  readonly key: string;
  readonly name: string;
  readonly kind: 'file' | 'directory';
  readonly size: string;
  readonly updatedAt: number;
  /** 只给测试定位用;真实目录里只有 strategy.md 需要它。 */
  readonly sizeTestId?: string;
}

/** `strategy.md` 的读取状态。 */
type DocumentState =
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly path: string; readonly markdown: string }
  | { readonly kind: 'error'; readonly message: string };

/** 文件卡的两个页签。 */
const DOC_TABS = ['document', 'signal'] as const;
type DocTab = typeof DOC_TABS[number];

/** `signal.pine` 的读取状态;`missing` 是「还没有脚本」,不是失败。 */
type SignalState =
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'missing' }
  | { readonly kind: 'ready'; readonly path: string; readonly script: string; readonly config: { readonly timeframe: string; readonly plot: string } }
  | { readonly kind: 'error'; readonly message: string };

/** 详情入参。 */
export interface StrategyDetailProps {
  readonly t: Translate;
  readonly strategy: StrategyView;
  readonly onOpenExecutorSession: (executorSessionId: string) => void;
  /** 会话页直接压整页；没有页面栈时仍走 onOpenExecutorSession。 */
  readonly onOpenJsonlExecutorSession?: (executorSessionId: string, title?: string) => void;
  readonly onRunStrategy: () => void;
  readonly onBack: () => void;
  readonly api?: TradingApi;
  /** 日期渲染用的语言标签;缺省时用 ISO 日期。 */
  readonly locale?: string;
  /** 刷新入口;缺省时不画 Auto/Refresh,而不是画一个点了没反应的按钮。 */
  readonly onRefresh?: () => void;
  /** 源 id → 当前语言的 label（来自 `/sources`）；缺省时显示 id。 */
  readonly sourceLabels?: Readonly<Record<string, string>>;
}

/**
 * 文件大小:字节数 → 人话。
 *
 * `FileStore` 不暴露 mtime,策略目录也没有 host 端清单;这里只对**已经读到的**
 * 正文报字节数,没读到就画 `—`,不用估算值填空。
 */
function sizeText(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return MISSING;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 策略详情。
 * @param props - 见 {@link StrategyDetailProps}。
 * @returns 详情页面。
 */
export function StrategyDetail({
  t, strategy, onOpenExecutorSession, onOpenJsonlExecutorSession, api, locale, onRefresh, sourceLabels,
}: StrategyDetailProps): ReactElement {
  const [strategyDocument, setStrategyDocument] = useState<DocumentState>(
    () => api?.readStrategyDocument === undefined ? { kind: 'unavailable' } : { kind: 'loading' },
  );
  const [attempt, setAttempt] = useState(0);
  const [files, setFiles] = useState<FilesState>(
    () => api?.readStrategyFiles === undefined ? { kind: 'fallback' } : { kind: 'loading' },
  );
  const [filesAttempt, setFilesAttempt] = useState(0);
  const [docTab, setDocTab] = useState<DocTab>('document');
  const [signal, setSignal] = useState<SignalState>(
    () => api?.readStrategySignal === undefined ? { kind: 'unavailable' } : { kind: 'loading' },
  );
  const [signalAttempt, setSignalAttempt] = useState(0);
  useEffect(() => {
    const reader = api?.readStrategyDocument;
    if (reader === undefined) {
      setStrategyDocument({ kind: 'unavailable' });
      return undefined;
    }
    let cancelled = false;
    // 重试时先把上一次的错误收起来:否则用户点了重试,看到的还是那条旧错误。
    setStrategyDocument((current) => current.kind === 'loading' ? current : { kind: 'loading' });
    void reader.call(api, strategy.id).then((next) => {
      if (!cancelled) setStrategyDocument({ kind: 'ready', path: next.path, markdown: next.markdown });
    }).catch((caught: unknown) => {
      if (!cancelled) setStrategyDocument({ kind: 'error', message: caught instanceof Error ? caught.message : String(caught) });
    });
    return () => { cancelled = true; };
  }, [api, strategy.id, attempt]);

  /*
   * 文件清单单独一条请求:旧 host 没有 `/strategies/:id/files` 时退回已知两项,
   * 而不是把整张表伪装成目录列表。失败只让这张卡说话,不影响 Runs/About。
   */
  useEffect(() => {
    const reader = api?.readStrategyFiles;
    if (reader === undefined) {
      setFiles({ kind: 'fallback' });
      return undefined;
    }
    let cancelled = false;
    setFiles((current) => current.kind === 'loading' ? current : { kind: 'loading' });
    void reader.call(api, strategy.id).then((next) => {
      if (!cancelled) setFiles({ kind: 'ready', path: next.path, files: next.files });
    }).catch((caught: unknown) => {
      if (!cancelled) setFiles({ kind: 'error', message: caught instanceof Error ? caught.message : String(caught) });
    });
    return () => { cancelled = true; };
  }, [api, strategy.id, filesAttempt]);

  /*
   * 信号脚本与 strategy.md 各读各的:一份读不到不该把另一个页签也变成错误。
   * 「还没有 signal.pine」是正常状态(configured:false),不是失败。
   */
  useEffect(() => {
    const reader = api?.readStrategySignal;
    if (reader === undefined) {
      setSignal({ kind: 'unavailable' });
      return undefined;
    }
    let cancelled = false;
    setSignal((current) => current.kind === 'loading' ? current : { kind: 'loading' });
    void reader.call(api, strategy.id).then((next) => {
      if (cancelled) return;
      setSignal(next.configured
        ? { kind: 'ready', path: next.path, script: next.script, config: next.config }
        : { kind: 'missing' });
    }).catch((caught: unknown) => {
      if (!cancelled) setSignal({ kind: 'error', message: caught instanceof Error ? caught.message : String(caught) });
    });
    return () => { cancelled = true; };
  }, [api, strategy.id, signalAttempt]);

  const docId = useId();
  const { executorSessions } = strategy;
  const accounts = strategyAccountLabels(strategy);
  /*
   * 策略级状态 = 最新那条 Executor Session 的状态,不是 `executorSessions[0]`(数组顺序不是时间顺序),
   * 也不是「只要有一个在跑就算运行中」:先停止旧 Executor Session 再新建一个,策略就是「待启动」;
   * 最新那条中断了,也不该被更早那个还在跑的 Executor Session 盖过去。
   */
  const latestExecutorSession = latestExecutorSessionOf(executorSessions);
  const status: ExecutorSessionStatus = latestExecutorSession?.status ?? 'created';
  const sessionModes = [...new Set(executorSessions.map((executorSession) => executorSession.riskRuleId).filter(Boolean))];
  const accountModes = [...new Set(strategy.accounts.map((account) => account.defaultRiskRuleId))];
  // 策略自身声明的模式优先于 Executor Session/账户的推导值;没有 Executor Session 时它就是唯一答案。
  const modes = strategy.strategy.riskRuleId === undefined
    ? (sessionModes.length === 0 ? accountModes : sessionModes)
    : [strategy.strategy.riskRuleId];
  const risk = modes.length === 0 ? MISSING : modes.map((mode) => riskLabel(t, mode)).join(' / ');
  const description = strategy.strategy.description;
  const tags = strategy.strategy.tags ?? [];
  const limits = riskLimitsOf(strategy.strategy.riskRuleConfig);
  const allowlist = limits?.symbolAllowlist ?? [];
  const lastExecutorSessionAt = latestExecutorSession?.createdAt ?? 0;
  /*
   * 三态共用一张表:ready 用宿主清单,fallback 用已知两项(旧 host),loading/error
   * 各占一行 —— 空白行会让「没有文件」和「还没读到」长得一样。
   */
  const fileRows: readonly FileRow[] = files.kind === 'ready'
    ? files.files.map((entry) => ({
      key: entry.name,
      name: entry.name,
      kind: entry.kind,
      size: entry.kind === 'directory'
        ? t(pluralKey('trading.sessions.count', entry.entries ?? 0), { count: entry.entries ?? 0 })
        : sizeText(entry.size),
      updatedAt: entry.updatedAt,
      ...(entry.name === 'strategy.md' ? { sizeTestId: 'strategy-md-size' } : {}),
    }))
    : files.kind === 'fallback'
      ? [
        { key: 'sessions', name: 'sessions/', kind: 'directory' as const, size: t(pluralKey('trading.sessions.count', executorSessions.length), { count: executorSessions.length }), updatedAt: lastExecutorSessionAt },
        {
          key: 'strategy.md', name: 'strategy.md', kind: 'file' as const,
          // 只有正文真的读到了才有字节数;读取中/失败画 —。
          size: strategyDocument.kind === 'ready' ? sizeText(new TextEncoder().encode(strategyDocument.markdown).byteLength) : MISSING,
          updatedAt: strategy.strategy.updatedAt,
          sizeTestId: 'strategy-md-size',
        },
      ]
      : [];
  const repoPath = files.kind === 'ready' ? files.path : `strategies/${strategy.slug}`;
  /** 卡片头右侧显示的路径跟随当前页签:两个文件各有各的路径。 */
  const activePath = docTab === 'document'
    ? (strategyDocument.kind === 'ready' ? strategyDocument.path : undefined)
    : (signal.kind === 'ready' ? signal.path : undefined);
  /*
   * About 的「Updated」是**文件**的最后修改时间,不是 Strategy 实体的 updatedAt:
   * 改了 strategy.md 正文但没动配置时,前者才会变。旧 host 没有目录清单时退回实体时间。
   */
  const strategyUpdatedAt = files.kind === 'ready'
    ? (files.files.find((entry) => entry.name === 'strategy.md')?.updatedAt ?? 0)
    : strategy.strategy.updatedAt;
  const mark = strategy.name.slice(0, 1).toUpperCase();

  return (
    <div className="dsh-invest-strategy-detail">
      <StrategySessions
        t={t} strategies={[strategy]} locale={locale} onRefresh={onRefresh}
        onOpen={(_, id, title) => {
          if (onOpenJsonlExecutorSession) onOpenJsonlExecutorSession(id, title);
          else onOpenExecutorSession(id);
        }}
      />

      <div className="dsh-invest-strategy-github">
        <div className="dsh-invest-strategy-files">
          <section className="dsh-invest-strategy-card dsh-invest-strategy-flush-card dsh-invest-strategy-files-card">
            <div className="dsh-invest-strategy-repo-bar">
              <Folder size={11} aria-hidden="true" />
              <span>{repoPath}</span>
              <span className="dsh-invest-strategy-tag">main</span>
            </div>
            <div className="dsh-invest-strategy-table-wrap">
              <table className="dsh-invest-strategy-file-table">
                <thead>
                  <tr>
                    <th data-col="name">{t('trading.files.name')}</th>
                    <th data-col="size">{t('trading.files.size')}</th>
                    <th data-col="updated">{t('trading.files.updated')}</th>
                  </tr>
                </thead>
                <tbody>
                  {files.kind === 'loading' ? (
                    <tr><td colSpan={3} className="dsh-invest-strategy-pending" role="status">{t('trading.files.loading')}</td></tr>
                  ) : files.kind === 'error' ? (
                    <tr>
                      <td colSpan={3}>
                        <span className="dsh-invest-strategy-unavailable" role="alert">{t('trading.files.error', { message: files.message })}</span>
                        <button type="button" className="dsh-invest-strategy-retry" data-testid="strategy-files-retry" onClick={() => { setFilesAttempt((value) => value + 1); }}>{t('trading.files.retry')}</button>
                      </td>
                    </tr>
                  ) : fileRows.length === 0 ? (
                    <tr><td colSpan={3} className="dsh-invest-strategy-unavailable">{t('trading.files.empty')}</td></tr>
                  ) : fileRows.map((row) => (
                    <tr key={row.key}>
                      <td data-col="name">
                        <span className="dsh-invest-strategy-file-name">
                          {row.kind === 'directory' ? <Folder size={11} aria-hidden="true" /> : <FileText size={11} aria-hidden="true" />}
                          {row.name}
                        </span>
                      </td>
                      {/* 目录行报「几条 Executor Session」,不报一个没有意义的字节数。 */}
                      <td data-col="size" {...(row.sizeTestId === undefined ? {} : { 'data-testid': row.sizeTestId })}>{row.size}</td>
                      {/* 0 是「没有 mtime 可报」,不是 1970 年。 */}
                      <td data-col="updated">{row.updatedAt > 0 ? formatDate(row.updatedAt, locale) : MISSING}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="dsh-invest-strategy-card dsh-invest-strategy-flush-card dsh-invest-strategy-md-card">
            <div className="dsh-invest-card-head dsh-invest-strategy-card-head">
              <FileText size={11} aria-hidden="true" />
              <TabList
                className="dsh-invest-strategy-doc-tabs"
                label={t('trading.signal.tabs')}
                items={DOC_TABS.map((value) => ({
                  value,
                  label: value === 'document' ? 'strategy.md' : 'signal.pine',
                  data: { 'data-testid': `strategy-doc-tab-${value}` },
                }))}
                value={docTab}
                onValueChange={(value) => { setDocTab(value as DocTab); }}
                idOf={(value) => `${docId}-${value}`}
                panelIdOf={() => `${docId}-panel`}
              />
              {activePath === undefined ? null : <span className="dsh-invest-strategy-md-path" title={activePath}>{activePath}</span>}
            </div>
            {docTab === 'document' ? (
              <div role="tabpanel" id={`${docId}-panel`} aria-labelledby={`${docId}-${docTab}`} className="dsh-invest-strategy-doc-panel">
                {strategyDocument.kind === 'ready' ? (
                  <pre className="dsh-invest-strategy-markdown">{strategyDocument.markdown}</pre>
                ) : (
                  <div className="dsh-invest-strategy-md-state">
                    {strategyDocument.kind === 'loading' ? <p className="dsh-invest-strategy-pending" role="status">{t('trading.files.loading')}</p>
                      : strategyDocument.kind === 'error' ? (
                        <div className="dsh-invest-strategy-error">
                          <p className="dsh-invest-strategy-unavailable" role="alert">{t('trading.files.error', { message: strategyDocument.message })}</p>
                          <button type="button" className="dsh-invest-strategy-retry" onClick={() => { setAttempt((value) => value + 1); }}>{t('trading.files.retry')}</button>
                        </div>
                      ) : <p className="dsh-invest-strategy-unavailable">{t('trading.files.unavailable')}</p>}
                  </div>
                )}
              </div>
            ) : (
              <div role="tabpanel" id={`${docId}-panel`} aria-labelledby={`${docId}-${docTab}`} className="dsh-invest-strategy-doc-panel">
                {signal.kind === 'ready' ? (
                  <div className="dsh-invest-strategy-signal-body">
                    <p className="dsh-invest-strategy-signal-meta">{t('trading.signal.meta', { timeframe: signal.config.timeframe, plot: signal.config.plot })}</p>
                    <pre className="dsh-invest-strategy-markdown">{signal.script}</pre>
                  </div>
                ) : (
                  <div className="dsh-invest-strategy-md-state">
                    {signal.kind === 'loading' ? <p className="dsh-invest-strategy-pending" role="status">{t('trading.files.loading')}</p>
                      : signal.kind === 'error' ? (
                        <div className="dsh-invest-strategy-error">
                          <p className="dsh-invest-strategy-unavailable" role="alert">{t('trading.signal.error', { message: signal.message })}</p>
                          <button type="button" className="dsh-invest-strategy-retry" data-testid="strategy-signal-retry" onClick={() => { setSignalAttempt((value) => value + 1); }}>{t('trading.files.retry')}</button>
                        </div>
                      ) : signal.kind === 'missing' ? <p className="dsh-invest-strategy-unavailable">{t('trading.signal.empty')}</p>
                        : <p className="dsh-invest-strategy-unavailable">{t('trading.signal.unavailable')}</p>}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        <aside className="dsh-invest-strategy-about">
          <section className="dsh-invest-strategy-card">
            <div className="dsh-invest-card-head dsh-invest-strategy-card-head">
              <span className="dsh-invest-strategy-card-title">{t('trading.about')}</span>
              {strategyUpdatedAt > 0 ? (
                <span className="dsh-invest-strategy-updated">{t('trading.strategy.updated', { date: formatDate(strategyUpdatedAt, locale) })}</span>
              ) : null}
            </div>
            <div className="dsh-invest-strategy-identity">
              <div className="dsh-invest-strategy-mark" aria-hidden="true">{mark}</div>
              <div className="dsh-invest-strategy-identity-main">
                <div className="dsh-invest-strategy-identity-title">{strategy.name}</div>
                <div className="dsh-invest-strategy-identity-sub">
                  <StatusPill status={status} label={t(`trading.session.status.${status}`)} />
                  {modes.length === 0 ? null : <span className="dsh-invest-strategy-tag">{risk}</span>}
                </div>
                <div className="dsh-invest-strategy-identity-sub">
                  <span>strategies/{strategy.slug}</span>
                  <span>{t(pluralKey('trading.strategy.sessionCount', executorSessions.length), { count: executorSessions.length })}</span>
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
                    <span className="dsh-invest-strategy-chips" data-kind="sources">
                      {strategy.dataProviderIds.length === 0 ? MISSING : strategySourceLabels(t, strategy, sourceLabels).map((label, index) => <span key={index}>{label}</span>)}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>{t('trading.strategy.accounts')}</dt>
                  <dd>
                    {accounts.length === 0 ? t('trading.strategy.noAccounts') : (
                      <span className="dsh-invest-strategy-chips">
                        {accounts.map(label => <span key={label}>{label}</span>)}
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{t('trading.strategy.riskRuleId')}</dt>
                  <dd>
                    <span className="dsh-invest-strategy-risk-cell">
                      <span>{risk}</span>
                      {limits === undefined ? null : (
                        <span className="dsh-invest-strategy-limit-line">
                          {t('trading.strategy.hardLimits')} · {t('trading.strategy.hardLimitOrder', { value: formatMoney(limits.maxOrderNotional) })} · {t('trading.strategy.hardLimitPosition', { value: formatMoney(limits.maxPositionNotional) })} · {t('trading.strategy.hardLimitDaily', { value: formatMoney(limits.maxDailyNotional) })} · {t('trading.strategy.hardLimitLoss', { value: formatMoney(limits.maxDailyLoss) })}
                          {allowlist.length === 0 ? null : <> · {t('trading.strategy.allowlist', { list: allowlist.map(instrumentLabelOf).join(', ') })}</>}
                        </span>
                      )}
                    </span>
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
