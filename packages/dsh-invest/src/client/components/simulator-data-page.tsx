/**
 * 单个本地模拟执行器的「数据就绪」台账。
 *
 * 矩阵/缺口/覆盖率来自 host 的**市场级聚合** `getMarketCoverage()`：一次请求里
 * 把「市场标的 × kinds × timeframes」的分母、就绪分子与缺口格算完，客户端不再
 * 翻几十页 `series`（那会走到请求超时）。`InstallationView` 只提供标的/体积/更新时间。
 *
 * 「补齐缺口」走真实的 `NewDownloadDialog`，市场预选当前品种；管理页不提供全局安装。
 *
 * @module dsh-invest/client/components/simulator-data-page
 */

import { Fragment, useEffect, useMemo, useState, type CSSProperties, type ReactElement } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button, Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import type {
  CreateDownloadInput,
  DataKind,
  DownloadsApi,
  IntentState,
  InstallationView,
  MarketCoverageView,
  MarketView,
  Timeframe,
} from '../downloads-api.ts';
import type { ExecutorInfo } from '../trading-api.ts';
import type { Translate } from '../i18n.ts';
import { NewDownloadDialog } from './downloads/new-download-dialog.tsx';

/** 数据台账入参。 */
export interface SimulatorDataPageProps {
  readonly t: Translate;
  readonly api: DownloadsApi;
  readonly row: InstallationView;
  /** 与模拟交易页同一个 `/executors` 结果；补齐弹窗的执行器下拉只列它。 */
  readonly executors?: readonly ExecutorInfo[];
  readonly onBack: () => void;
  /** 只读实例：禁用补齐。 */
  readonly readOnly?: boolean;
}

/** 字节 → 人类可读。 */
function bytesText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/** 时间戳 → 本地日期；缺失返回 `—`。 */
function dayText(ms: number | undefined): string {
  if (ms === undefined) return '—';
  return new Date(ms).toISOString().slice(0, 10);
}

/** 已经落定的 Intent 状态；`live`（follow）不在这里，因为它本来就长期跑。 */
const SETTLED_INTENT_STATES: ReadonlySet<IntentState> = new Set(['done', 'failed', 'blocked', 'paused']);

/**
 * 等这次下载落盘再返回。
 *
 * 「补齐缺口」必须先等 Intent 结束，再让 host 按市场补索引；否则索引读到的还是下载前的湖，
 * 页面刷新后数字不会变。超时/读不到就放弃等待，让索引与刷新尽量回答。
 */
async function waitForIntent(api: DownloadsApi, intentId: string): Promise<void> {
  const deadline = Date.now() + 180_000;
  for (;;) {
    let state: IntentState | undefined;
    try {
      const list = await api.listIntents();
      state = list.intents.find((item) => item.id === intentId)?.state;
    } catch {
      return;
    }
    if (state === undefined || SETTLED_INTENT_STATES.has(state) || state === 'live') return;
    if (Date.now() >= deadline) return;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

/** 安装状态 → 标签。 */
function statusOf(t: Translate, row: InstallationView): { readonly label: string; readonly tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral' } {
  if (row.state === 'installed') return { label: t('data.status.ready'), tone: 'success' };
  if (row.state === 'installing') return { label: t('data.status.installing'), tone: 'info' };
  if (row.state === 'paused') return { label: t('data.status.paused'), tone: 'warning' };
  if (row.state === 'failed') return { label: t('data.status.failed'), tone: 'danger' };
  return { label: t('data.status.needs'), tone: 'warning' };
}

/** 品种展示名（未识别时保留原值）。 */
function marketTypeLabel(t: Translate, marketType: string): string {
  switch (marketType) {
    case 'spot': return t('simulator.marketType.spot');
    case 'usdm': return t('simulator.marketType.usdm');
    case 'coinm': return t('simulator.marketType.coinm');
    case 'perp': return t('simulator.marketType.perp');
    case 'future': return t('simulator.marketType.future');
    case 'option': return t('simulator.marketType.option');
    case 'stock': return t('simulator.marketType.stock');
    default: return marketType;
  }
}

/** 数据类型展示名。 */
function kindLabel(t: Translate, kind: DataKind): string {
  switch (kind) {
    case 'trade': return t('data.kind.trade');
    case 'markPrice': return t('data.kind.markPrice');
    case 'indexPrice': return t('data.kind.indexPrice');
    case 'premiumIndex': return t('data.kind.premiumIndex');
  }
}

/** 一组单元格/序列的覆盖。 */
interface GroupStat {
  readonly done: number;
  readonly total: number;
  readonly pct: number;
}

/** 一组 {done,total} 的百分比。 */
function pctOf(done: number, total: number): number {
  return total === 0 ? 0 : Math.round((done / total) * 100);
}

/** 一组单元格的覆盖。 */
function statOfCells(cells: readonly MarketCoverageView['cells'][number][]): GroupStat {
  const done = cells.reduce((sum, cell) => sum + cell.done, 0);
  const total = cells.reduce((sum, cell) => sum + cell.total, 0);
  return { done, total, pct: pctOf(done, total) };
}

/**
 * 单个执行器的数据台账。
 * @param props - 见 {@link SimulatorDataPageProps}。
 * @returns 页面。
 */
export function SimulatorDataPage({ t, api, row, onBack, readOnly = false, executors }: SimulatorDataPageProps): ReactElement {
  const [current, setCurrent] = useState<InstallationView>(row);
  const [coverage, setCoverage] = useState<MarketCoverageView | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [markets, setMarkets] = useState<readonly MarketView[]>([]);
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setCurrent(row); }, [row]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    void api.getMarketCoverage(current.venue, current.marketType).then((value) => {
      if (!cancelled) setCoverage(value);
    }).catch((caught: unknown) => {
      if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [api, current.venue, current.marketType]);

  useEffect(() => {
    let cancelled = false;
    void api.listMarkets().then((list) => {
      if (!cancelled) setMarkets(list.markets);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [api]);

  const refresh = async (): Promise<void> => {
    try {
      const list = await api.listInstallations();
      const next = list.installations.find((item) => item.id === current.id);
      if (next !== undefined) setCurrent(next);
    } catch {
      // 刷新失败不覆盖当前快照；用户仍可看到上一份事实。
    }
    try {
      setCoverage(await api.getMarketCoverage(current.venue, current.marketType));
    } catch {
      // 覆盖率刷新失败时保留旧值。
    }
  };

  const submit = async (input: CreateDownloadInput): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      const created = await (input.action === 'latest'
        ? api.createLatest(input)
        : input.action === 'follow'
          ? api.subscribe(input)
          : api.createStatic(input));
      // 先关弹窗，页面进入「补齐中」；下载是调度器异步跑的，等它落定再补索引。
      setDialog(false);
      await waitForIntent(api, created.intentId);
      await api.indexMarketCoverage(current.venue, current.marketType).catch(() => undefined);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const status = statusOf(t, current);
  const coveragePct = coverage?.overall.pct ?? current.coveragePct;
  const pct = Math.max(0, Math.min(100, Math.round(coveragePct)));
  const symbols = coverage?.symbols ?? current.symbolsTotal;
  const expected = coverage?.overall.total ?? current.seriesTotal;
  const ready = coverage?.overall.done ?? current.seriesDone;
  const readyState = current.state === 'installed' && pct >= 100;

  const kinds = coverage?.kinds ?? [];
  const tfs = coverage?.timeframes ?? [];
  const cells = coverage?.cells ?? [];
  const gaps = coverage?.gaps ?? [];
  const kindStats = useMemo(() => new Map(kinds.map((kind) => [kind, statOfCells(cells.filter((cell) => cell.kind === kind))])), [kinds, cells]);
  const tfStats = useMemo(() => new Map(tfs.map((tf) => [tf, statOfCells(cells.filter((cell) => cell.tf === tf))])), [tfs, cells]);
  const gapSymbols = useMemo(() => new Set(gaps.map((gap) => `${gap.kind}:${gap.tf}`)).size, [gaps]);
  const gapSegments = gaps.reduce((sum, gap) => sum + gap.segments, 0);
  const gapBytes = gaps.reduce((sum, gap) => sum + gap.bytes, 0);

  const planRows = useMemo(() => ([
    { label: t('data.plan.requirement'), value: expected > 0 ? `${expected.toLocaleString()} ${t('data.stat.series')}` : '—' },
    { label: t('data.plan.current'), value: expected > 0 ? `${ready.toLocaleString()} / ${expected.toLocaleString()}` : '—' },
    { label: t('data.plan.source'), value: current.venue },
    { label: t('data.plan.storage'), value: bytesText(current.bytes) },
    { label: t('data.plan.updated'), value: dayText(current.latestAt ?? current.updatedAt) },
  ]), [current, expected, ready, t]);

  return (
    <section className="dsh-invest-data-page" data-testid="simulator-data-page" aria-label={t('data.title')}>
      <header className="dsh-invest-data-head">
        <Button size="sm" variant="outline" data-action="back" icon={<ArrowLeft size={12} aria-hidden="true" />} onClick={onBack}>{t('data.back')}</Button>
        <div className="dsh-invest-data-title">
          <h2>{t('data.title')}</h2>
          <p className="dsh-invest-data-meta">
            <span>{current.venue}</span>
            <span>{marketTypeLabel(t, current.marketType)}</span>
            <code>{current.paperExecutorId}</code>
            <span>{symbols > 0 ? symbols.toLocaleString() : '—'} {t('data.stat.symbols')}</span>
          </p>
        </div>
        <Tag tone={status.tone}>{status.label}</Tag>
      </header>

      {readOnly ? <p className="dsh-invest-simulator-readonly" role="status">{t('simulator.readOnly')}</p> : null}
      {error === undefined ? null : <div className="dsh-invest-downloads-error" role="alert"><p>{error}</p></div>}
      {loading ? <p className="dsh-invest-downloads-placeholder">{t('data.loading')}</p> : null}

      <div className="dsh-invest-data-verdict">
        <div className="dsh-invest-data-ring" data-tone={readyState ? 'ok' : 'warn'} style={{ '--pct': pct } as CSSProperties}>
          <strong>{pct}%</strong>
          <span>{t('data.coverage')}</span>
        </div>
        <div className="dsh-invest-data-verdict-copy">
          <h3>{readyState ? t('data.status.ready') : `还差 ${(100 - coveragePct).toFixed(1)} pp`}</h3>
          <p>{current.symbolsDone.toLocaleString()} / {symbols > 0 ? symbols.toLocaleString() : '—'} {t('data.stat.symbols')} · {ready.toLocaleString()} / {expected > 0 ? expected.toLocaleString() : '—'} {t('data.stat.series')}</p>
        </div>
        <Button size="sm" variant="primary" data-action="install" disabled={readOnly || busy} onClick={() => { setDialog(true); }}>{busy ? t('data.installing') : t('data.install')}</Button>
      </div>

      <div className="dsh-invest-data-stats">
        <div><span>{t('data.stat.symbols')}</span><b>{symbols > 0 ? symbols.toLocaleString() : '—'}</b></div>
        <div><span>{t('data.stat.series')}</span><b>{expected > 0 ? `${ready.toLocaleString()} / ${expected.toLocaleString()}` : '—'}</b></div>
        <div data-tone={gaps.length === 0 ? 'ok' : 'warn'}><span>{t('data.stat.gaps')}</span><b>{gaps.length} 处</b></div>
        <div data-tone={current.bytes === 0 ? 'ok' : 'warn'}><span>{t('data.stat.bytes')}</span><b>{bytesText(current.bytes)}</b></div>
        <div><span>{t('data.stat.updated')}</span><b>{dayText(current.latestAt ?? current.updatedAt)}</b></div>
      </div>

      <div className="dsh-invest-data-grid">
        <div className="dsh-invest-data-panel">
          <div className="dsh-invest-data-panel-head"><h3>{t('data.matrix.title')}</h3><span>{expected > 0 ? `${ready} / ${expected} · ${pct}%` : '—'}</span></div>
          {kinds.length === 0 || tfs.length === 0 ? (loading ? null : <p className="dsh-invest-data-empty">{t('data.noSeries')}</p>) : (
            <div className="dsh-invest-data-matrix-wrap">
              <div className="dsh-invest-data-matrix" style={{ '--cols': tfs.length } as CSSProperties}>
                <span className="dsh-invest-data-matrix-type">{t('data.matrix.type')}</span>
                {tfs.map((tf) => <span key={tf} className="dsh-invest-data-matrix-cell is-head">{tf}</span>)}
                <span className="dsh-invest-data-matrix-cell is-head">{t('data.matrix.total')}</span>
                {kinds.map((kind) => (
                  <Fragment key={kind}>
                    <span className="dsh-invest-data-matrix-type">{kindLabel(t, kind)}</span>
                    {tfs.map((tf) => {
                      const cell = cells.find((one) => one.kind === kind && one.tf === tf);
                      const value = cell === undefined ? undefined : pctOf(cell.done, cell.total);
                      return <span key={tf} className={`dsh-invest-data-matrix-cell${value === undefined ? ' is-na' : value === 100 ? ' is-ok' : ' is-warn'}`}>{value === undefined ? '—' : `${value}%`}</span>;
                    })}
                    {(() => {
                      const stat = kindStats.get(kind);
                      const value = stat === undefined ? undefined : stat.pct;
                      return <span className={`dsh-invest-data-matrix-cell is-total${value === undefined ? ' is-na' : value === 100 ? ' is-ok' : ' is-warn'}`}>{value === undefined ? '—' : `${value}%`}</span>;
                    })()}
                  </Fragment>
                ))}
                <span className="dsh-invest-data-matrix-type is-foot">{t('data.matrix.freq')}</span>
                {tfs.map((tf) => {
                  const stat = tfStats.get(tf);
                  const value = stat === undefined ? undefined : stat.pct;
                  return <span key={tf} className={`dsh-invest-data-matrix-cell is-foot${value === undefined ? ' is-na' : value === 100 ? ' is-ok' : ' is-warn'}`}>{value === undefined ? '—' : `${value}%`}</span>;
                })}
                <span className={`dsh-invest-data-matrix-cell is-foot is-total${expected === 0 ? ' is-na' : pct === 100 ? ' is-ok' : ' is-warn'}`}>{expected > 0 ? `${pct}%` : '—'}</span>
              </div>
            </div>
          )}
        </div>

        <div className="dsh-invest-data-panel">
          <div className="dsh-invest-data-panel-head"><h3>{t('data.plan.current')}</h3><span>{expected > 0 ? `${pct}%` : '—'}</span></div>
          <dl className="dsh-invest-data-plan">
            {planRows.map((entry) => (
              <div key={entry.label}><dt>{entry.label}</dt><dd>{entry.value}</dd></div>
            ))}
          </dl>
        </div>
      </div>

      {gaps.length === 0 ? null : (
        <section className="dsh-invest-data-panel">
          <div className="dsh-invest-data-panel-head">
            <h3>{t('data.gap.title')}</h3>
            <span>{gaps.length} 处 · {gapSymbols} 格 · {gapSegments} 段 · {bytesText(gapBytes)}</span>
          </div>
          <div className="dsh-invest-data-gap-wrap">
            <table className="dsh-invest-data-gap">
              <thead>
                <tr>
                  <th>{t('data.gap.type')}</th><th>{t('data.gap.freq')}</th><th>{t('data.gap.coverage')}</th>
                  <th>{t('data.gap.symbols')}</th><th>{t('data.gap.segments')}</th><th>{t('data.gap.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {gaps.map((gap) => {
                  const total = symbols;
                  const done = Math.max(0, total - gap.symbols);
                  return (
                    <tr key={`${gap.kind}:${gap.tf}`} data-gap={`${gap.kind}:${gap.tf}`}>
                      <td>{kindLabel(t, gap.kind)}</td>
                      <td>{gap.tf}</td>
                      <td><span className="dsh-invest-data-gap-bar"><i style={{ width: `${pctOf(done, total)}%` }} /><b>{pctOf(done, total)}%</b></span></td>
                      <td>{gap.symbols}</td>
                      <td>{gap.segments}</td>
                      <td>{bytesText(gap.bytes)}</td>
                    </tr>
                  );
                })}
                <tr className="is-total">
                  <td>{t('data.gap.total')}</td><td>{gaps.length} 处</td><td>{pct}%</td>
                  <td>{gapSymbols}</td><td>{gapSegments}</td><td>{bytesText(gapBytes)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {dialog ? (
        <NewDownloadDialog
          t={t}
          api={api}
          markets={markets}
          executors={executors}
          readOnly={readOnly || busy}
          initial={{
            venue: current.venue,
            marketType: current.marketType,
            // 缺口在哪些周期就预选哪些周期；一个都没有时交给弹窗按市场默认。
            ...(gaps.length === 0 ? {} : { tfs: [...new Set(gaps.map((gap) => gap.tf))] }),
          }}
          onCancel={() => { setDialog(false); }}
          onSubmit={(input) => { void submit(input); }}
        />
      ) : null}
    </section>
  );
}
