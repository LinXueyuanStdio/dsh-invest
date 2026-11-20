/**
 * 单个本地模拟执行器的「数据就绪」台账。
 *
 * 聚合事实来自 `InstallationView`；类型×频率矩阵与缺口明细来自真实的
 * `SeriesView`（`listSeries({venue, marketType})`，按 200 行翻页，读到上限会明说
 * 不完整）。覆盖率的定义是**该组序列里完整序列的比例**：完整 = 至少有一段覆盖，
 * 且没有 missing 段。
 *
 * 「补齐缺口」走真实的 `NewDownloadDialog`，市场预选当前品种；管理页不再提供
 * 全局的「安装市场」。
 *
 * @module dsh-invest/client/components/simulator-data-page
 */

import { Fragment, useEffect, useMemo, useState, type CSSProperties, type ReactElement } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button, Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import {
  DATA_KINDS,
  TIMEFRAMES,
  type CreateDownloadInput,
  type DataKind,
  type DownloadsApi,
  type InstallationView,
  type MarketView,
  type SeriesView,
  type Timeframe,
} from '../downloads-api.ts';
import type { Translate } from '../i18n.ts';
import { NewDownloadDialog } from './downloads/new-download-dialog.tsx';

/** 序列行每页多少：host 的上限。 */
const SERIES_PAGE = 200;
/** 翻页上限；到顶要说出来，不能把「只读了一部分」当成完整。 */
const SERIES_PAGE_CAP = 40;

/** 数据台账入参。 */
export interface SimulatorDataPageProps {
  readonly t: Translate;
  readonly api: DownloadsApi;
  readonly row: InstallationView;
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

/** 一条序列完整吗：至少一段覆盖，且没有 missing 段。 */
function isComplete(series: SeriesView): boolean {
  return series.segments.length > 0 && series.segments.every((segment) => segment.status !== 'missing');
}

/** 一组序列的覆盖统计。 */
interface GroupStat {
  readonly done: number;
  readonly total: number;
  readonly pct: number;
}

/** 一组序列的覆盖。 */
function statOf(list: readonly SeriesView[]): GroupStat | undefined {
  if (list.length === 0) return undefined;
  const done = list.filter(isComplete).length;
  return { done, total: list.length, pct: Math.round((done / list.length) * 100) };
}

/** 一行缺口。 */
interface GapRow {
  readonly kind: DataKind;
  readonly tf: Timeframe;
  readonly done: number;
  readonly total: number;
  readonly symbols: number;
  readonly segments: number;
  readonly bytes: number;
}

/** 一个缺口组的统计。 */
function gapOf(list: readonly SeriesView[]): Omit<GapRow, 'kind' | 'tf'> | undefined {
  const bad = list.filter((series) => !isComplete(series));
  if (bad.length === 0) return undefined;
  return {
    done: list.length - bad.length,
    total: list.length,
    symbols: new Set(bad.map((series) => series.symbol)).size,
    segments: bad.reduce((sum, series) => sum + series.segments.filter((segment) => segment.status === 'missing').length, 0),
    bytes: bad.reduce((sum, series) => sum + series.bytes, 0),
  };
}

/**
 * 单个执行器的数据台账。
 * @param props - 见 {@link SimulatorDataPageProps}。
 * @returns 页面。
 */
export function SimulatorDataPage({ t, api, row, onBack, readOnly = false }: SimulatorDataPageProps): ReactElement {
  const [current, setCurrent] = useState<InstallationView>(row);
  const [markets, setMarkets] = useState<readonly MarketView[]>([]);
  const [liveSymbols, setLiveSymbols] = useState<number | undefined>(undefined);
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [series, setSeries] = useState<readonly SeriesView[]>([]);
  const [seriesLoading, setSeriesLoading] = useState(true);
  const [seriesError, setSeriesError] = useState<string | undefined>(undefined);
  const [partial, setPartial] = useState(false);
  const [seriesNonce, setSeriesNonce] = useState(0);

  useEffect(() => { setCurrent(row); }, [row]);

  useEffect(() => {
    let cancelled = false;
    void api.listMarkets().then((list) => {
      if (!cancelled) setMarkets(list.markets);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [api]);

  useEffect(() => {
    let cancelled = false;
    setSeriesLoading(true);
    setSeriesError(undefined);
    setPartial(false);
    void (async () => {
      const rows: SeriesView[] = [];
      let cursor: string | undefined;
      let pages = 0;
      try {
        do {
          const page = await api.listSeries({
            venue: current.venue,
            marketType: current.marketType,
            limit: SERIES_PAGE,
            ...(cursor === undefined ? {} : { cursor }),
          });
          rows.push(...page.series);
          cursor = page.nextCursor ?? undefined;
          pages += 1;
        } while (cursor !== undefined && pages < SERIES_PAGE_CAP);
        if (cancelled) return;
        setSeries(rows);
        setPartial(cursor !== undefined);
      } catch (caught) {
        if (!cancelled) setSeriesError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        if (!cancelled) setSeriesLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [api, current.venue, current.marketType, seriesNonce]);

  const refresh = async (): Promise<void> => {
    try {
      const list = await api.listInstallations();
      const next = list.installations.find((item) => item.id === current.id);
      if (next !== undefined) setCurrent(next);
    } catch {
      // 刷新失败不覆盖当前快照；用户仍可看到上一份事实。
    }
    setSeriesNonce((value) => value + 1);
  };

  const submit = async (input: CreateDownloadInput): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await (input.action === 'latest'
        ? api.createLatest(input)
        : input.action === 'follow'
          ? api.subscribe(input)
          : api.createStatic(input));
      setDialog(false);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const status = statusOf(t, current);
  const kinds = useMemo(() => DATA_KINDS.filter((kind) => series.some((item) => item.kind === kind)), [series]);
  const tfs = useMemo(() => TIMEFRAMES.filter((tf) => series.some((item) => item.tf === tf)), [series]);
  const overall = useMemo(() => statOf(series), [series]);
  // 首屏覆盖率用 host 的「已就绪序列 / 应下载序列」口径；矩阵是明细分布，不能各算一套。
  // 标的规模 / kinds × timeframes 只认市场名录；名录未建索引时问实时目录。
  const market = markets.find((one) => one.venue === current.venue && one.marketType === current.marketType);
  const symbolsTotal = market === undefined ? undefined : (market.symbols > 0 ? market.symbols : (liveSymbols !== undefined && liveSymbols > 0 ? liveSymbols : undefined));
  const expectedSeries = symbolsTotal === undefined || market === undefined
    ? 0
    : symbolsTotal * market.kinds.length * market.timeframes.length;
  const coverage = expectedSeries > 0 ? (current.seriesDone / expectedSeries) * 100 : current.coveragePct;
  const pct = Math.max(0, Math.min(100, Math.round(coverage)));
  useEffect(() => {
    if (market === undefined || market.symbolsIndexed === true || market.symbols > 0) return undefined;
    let cancelled = false;
    void api.listSymbols({ venue: current.venue, marketType: current.marketType, limit: 1 }).then((page) => {
      if (!cancelled && page.total > 0) setLiveSymbols(page.total);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [api, current.venue, current.marketType, market]);
  const ready = current.state === 'installed' && coverage >= 100;

  const cell = (kind: DataKind, tf: Timeframe): GroupStat | undefined =>
    statOf(series.filter((item) => item.kind === kind && item.tf === tf));
  const kindStat = (kind: DataKind): GroupStat | undefined =>
    statOf(series.filter((item) => item.kind === kind));
  const tfStat = (tf: Timeframe): GroupStat | undefined =>
    statOf(series.filter((item) => item.tf === tf));

  const gaps = useMemo<readonly GapRow[]>(() => {
    const rows: GapRow[] = [];
    for (const kind of kinds) {
      for (const tf of tfs) {
        const gap = gapOf(series.filter((item) => item.kind === kind && item.tf === tf));
        if (gap !== undefined) rows.push({ kind, tf, ...gap });
      }
    }
    return rows.sort((a, b) => a.done / a.total - b.done / b.total);
  }, [kinds, tfs, series]);
  const gapTotal = useMemo(() => ({
    rows: gaps.length,
    symbols: new Set(series.filter((item) => !isComplete(item)).map((item) => item.symbol)).size,
    segments: gaps.reduce((sum, gap) => sum + gap.segments, 0),
    bytes: gaps.reduce((sum, gap) => sum + gap.bytes, 0),
  }), [gaps, series]);

  const planRows = useMemo(() => ([
    { label: t('data.plan.requirement'), value: expectedSeries > 0 ? `${expectedSeries.toLocaleString()} ${t('data.stat.series')}` : '—' },
    { label: t('data.plan.current'), value: expectedSeries > 0 ? `${current.seriesDone.toLocaleString()} / ${expectedSeries.toLocaleString()}` : '—' },
    { label: t('data.plan.source'), value: current.venue },
    { label: t('data.plan.storage'), value: bytesText(current.bytes) },
    { label: t('data.plan.updated'), value: dayText(current.latestAt ?? current.updatedAt) },
  ]), [current, expectedSeries, t]);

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
            <span>{symbolsTotal === undefined ? '—' : symbolsTotal.toLocaleString()} {t('data.stat.symbols')}</span>
          </p>
        </div>
        <Tag tone={status.tone}>{status.label}</Tag>
      </header>

      {readOnly ? <p className="dsh-invest-simulator-readonly" role="status">{t('simulator.readOnly')}</p> : null}
      {error === undefined ? null : <div className="dsh-invest-downloads-error" role="alert"><p>{error}</p></div>}

      <div className="dsh-invest-data-verdict">
        <div className="dsh-invest-data-ring" data-tone={ready ? 'ok' : 'warn'} style={{ '--pct': pct } as CSSProperties}>
          <strong>{pct}%</strong>
          <span>{t('data.coverage')}</span>
        </div>
        <div className="dsh-invest-data-verdict-copy">
          <h3>{ready ? t('data.status.ready') : `还差 ${(100 - coverage).toFixed(1)} pp`}</h3>
          <p>{current.symbolsDone.toLocaleString()} / {symbolsTotal === undefined ? '—' : symbolsTotal.toLocaleString()} {t('data.stat.symbols')} · {current.seriesDone.toLocaleString()} / {expectedSeries > 0 ? expectedSeries.toLocaleString() : '—'} {t('data.stat.series')}</p>
        </div>
        <Button size="sm" variant="primary" data-action="install" disabled={readOnly || busy} onClick={() => { setDialog(true); }}>{t('data.install')}</Button>
      </div>

      <div className="dsh-invest-data-stats">
        <div><span>{t('data.stat.symbols')}</span><b>{symbolsTotal === undefined ? '—' : symbolsTotal.toLocaleString()}</b></div>
        <div><span>{t('data.stat.series')}</span><b>{expectedSeries > 0 ? `${current.seriesDone.toLocaleString()} / ${expectedSeries.toLocaleString()}` : '—'}</b></div>
        <div data-tone={gapTotal.rows === 0 ? 'ok' : 'warn'}><span>{t('data.stat.gaps')}</span><b>{gaps.length} 处</b></div>
        <div data-tone={gapTotal.bytes === 0 ? 'ok' : 'warn'}><span>{t('data.stat.bytes')}</span><b>{bytesText(current.bytes)}</b></div>
        <div><span>{t('data.stat.updated')}</span><b>{dayText(current.latestAt ?? current.updatedAt)}</b></div>
      </div>

      <div className="dsh-invest-data-grid">
        <div className="dsh-invest-data-panel">
          <div className="dsh-invest-data-panel-head"><h3>{t('data.matrix.title')}</h3><span>{overall === undefined ? '—' : `${overall.done} / ${overall.total} · ${overall.pct}%`}</span></div>
          {seriesLoading ? <p className="dsh-invest-downloads-placeholder">{t('data.loading')}</p> : null}
          {seriesError === undefined ? null : <div className="dsh-invest-downloads-error" role="alert"><p>{seriesError}</p></div>}
          {partial ? <p className="dsh-invest-data-partial" role="status">{t('data.partial')}</p> : null}
          {tfs.length === 0 || kinds.length === 0 ? (seriesLoading ? null : <p className="dsh-invest-data-empty">{t('data.noSeries')}</p>) : (
            <div className="dsh-invest-data-matrix-wrap">
              <div className="dsh-invest-data-matrix" style={{ '--cols': tfs.length } as CSSProperties}>
                <span className="dsh-invest-data-matrix-type">{t('data.matrix.type')}</span>
                {tfs.map((tf) => <span key={tf} className="dsh-invest-data-matrix-cell is-head">{tf}</span>)}
                <span className="dsh-invest-data-matrix-cell is-head">{t('data.matrix.total')}</span>
                {kinds.map((kind) => (
                  <Fragment key={kind}>
                    <span className="dsh-invest-data-matrix-type">{kindLabel(t, kind)}</span>
                    {tfs.map((tf) => {
                      const value = cell(kind, tf);
                      return <span key={tf} className={`dsh-invest-data-matrix-cell${value === undefined ? ' is-na' : value.pct === 100 ? ' is-ok' : ' is-warn'}`}>{value === undefined ? '—' : `${value.pct}%`}</span>;
                    })}
                    {(() => {
                      const value = kindStat(kind);
                      return <span className={`dsh-invest-data-matrix-cell is-total${value === undefined ? ' is-na' : value.pct === 100 ? ' is-ok' : ' is-warn'}`}>{value === undefined ? '—' : `${value.pct}%`}</span>;
                    })()}
                  </Fragment>
                ))}
                <span className="dsh-invest-data-matrix-type is-foot">{t('data.matrix.freq')}</span>
                {tfs.map((tf) => {
                  const value = tfStat(tf);
                  return <span key={tf} className={`dsh-invest-data-matrix-cell is-foot${value === undefined ? ' is-na' : value.pct === 100 ? ' is-ok' : ' is-warn'}`}>{value === undefined ? '—' : `${value.pct}%`}</span>;
                })}
                <span className={`dsh-invest-data-matrix-cell is-foot is-total${overall === undefined ? ' is-na' : overall.pct === 100 ? ' is-ok' : ' is-warn'}`}>{overall === undefined ? '—' : `${overall.pct}%`}</span>
              </div>
            </div>
          )}
        </div>

        <div className="dsh-invest-data-panel">
          <div className="dsh-invest-data-panel-head"><h3>{t('data.plan.current')}</h3><span>{overall === undefined ? '—' : `${overall.pct}%`}</span></div>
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
            <span>{gaps.length} 处 · {gapTotal.symbols} {t('data.stat.symbols')} · {gapTotal.segments} 段 · {bytesText(gapTotal.bytes)}</span>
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
                {gaps.map((gap) => (
                  <tr key={`${gap.kind}:${gap.tf}`} data-gap={`${gap.kind}:${gap.tf}`}>
                    <td>{kindLabel(t, gap.kind)}</td>
                    <td>{gap.tf}</td>
                    <td><span className="dsh-invest-data-gap-bar"><i style={{ width: `${(gap.done / gap.total) * 100}%` }} /><b>{Math.round((gap.done / gap.total) * 100)}%</b></span></td>
                    <td>{gap.symbols}</td>
                    <td>{gap.segments}</td>
                    <td>{bytesText(gap.bytes)}</td>
                  </tr>
                ))}
                <tr className="is-total">
                  <td>{t('data.gap.total')}</td><td>{gaps.length} 处</td><td>{pct}%</td>
                  <td>{gapTotal.symbols}</td><td>{gapTotal.segments}</td><td>{bytesText(gapTotal.bytes)}</td>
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
          readOnly={readOnly || busy}
          initial={{ venue: current.venue, marketType: current.marketType }}
          onCancel={() => { setDialog(false); }}
          onSubmit={(input) => { void submit(input); }}
        />
      ) : null}
    </section>
  );
}
