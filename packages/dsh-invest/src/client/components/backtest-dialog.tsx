/**
 * 图表页的回测对话框：选图上的策略指标、定区间、运行、看结果与历史。
 *
 * 脚本来源是图上已有的 `strategy()` 指标（代码编辑器负责写）。结果按一张业绩单排版：
 * 收益率与净值曲线是主体，其余指标压在一条分隔线上，成交明细在下方；运行设置与历史
 * 运行收在右栏。
 *
 * @module dsh-invest/client/components/backtest-dialog
 */

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { timeframeLabel } from '@luxalgo/vela/widget';
import { X } from 'lucide-react';
import type { ChartDocument, ChartInstrument, Report, Study } from '../../shared/document.ts';
import type { LocaleId } from '../../shared/locale.ts';
import { describeError } from '../../shared/errors.ts';
import type { Translate } from '../i18n.ts';
import {
  BACKTEST_REPORT_EVENT,
  createBacktestApi,
  type BacktestClient,
  type ChartBacktestDetail,
  type ChartBacktestRun,
  type ChartBacktestTrade,
} from '../backtest-api.ts';
import { mountEquityChart, type EquityChartHandle } from '../chart/equity-chart.ts';
import { formatDate, formatDateTime, formatMoney, formatPct } from '../trading-format.ts';

/** 顶格的 `strategy(` 声明,与宿主入口的判定一致。 */
const STRATEGY_DECLARATION = /(^|\n)[ \t]*strategy\s*\(/;
/** 声明里的策略名:下拉里用它,不依赖 Vela 给指标起的标题。 */
const STRATEGY_TITLE = /(?:^|\n)[ \t]*strategy\s*\(\s*["']([^"']+)["']/;
/** 成交表最多渲染多少行:更早的成交在 result.json 里,这里不铺满整屏。 */
const TRADE_ROWS = 50;

/** 一条能回测的指标。 */
export interface BacktestStrategyOption {
  readonly id: string;
  readonly title: string;
}

/** 从画布上的指标里挑出策略脚本。 */
export function strategyOptionsOf(studies: readonly Study[]): BacktestStrategyOption[] {
  return studies
    .filter((study) => study.language === 'pine' && (study.source ?? '') !== ''
      && STRATEGY_DECLARATION.test(study.source ?? ''))
    .map((study) => {
      const declared = STRATEGY_TITLE.exec(study.source ?? '')?.[1];
      return { id: study.id, title: declared ?? study.title };
    });
}

/** 日期输入 → epoch 毫秒;空或非法返回 undefined。 */
function instantOf(day: string, endOfDay: boolean): number | undefined {
  if (day.trim() === '') return undefined;
  const value = Date.parse(`${day.trim()}T${endOfDay ? '23:59:59' : '00:00:00'}Z`);
  return Number.isFinite(value) ? value : undefined;
}

/** 输入框里的日期是否可读;空串是「留空」。 */
function validDay(day: string): boolean {
  const value = day.trim();
  if (value === '') return true;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && instantOf(value, false) !== undefined;
}

/** 日期输入框的初值（UTC 日期）。 */
function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** 报告里的数据区间。 */
function rangeOf(report: Report): string {
  return `${formatDate(report.source.from)} – ${formatDate(report.source.to)}`;
}

/** 报告的排序键。 */
function ordering(report: Report): number {
  return report.createdAt ?? report.source.to;
}

/** 历史行的时刻；同一分钟内的两次运行也要能区分。 */
function runTimeOf(ms: number, locale: LocaleId): string {
  const tag = locale === 'zh' ? 'zh-CN' : 'en-US';
  const at = new Date(ms);
  const date = at.toLocaleDateString(tag, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const time = at.toLocaleTimeString(tag, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `${date} ${time}`;
}

/** 收益的配色档。 */
function toneOf(value: number | undefined): 'is-up' | 'is-down' | 'is-flat' {
  if (value === undefined || !Number.isFinite(value) || value === 0) return 'is-flat';
  return value > 0 ? 'is-up' : 'is-down';
}

/** 数量按可读精度显示，去掉尾随零。 */
function formatQty(value: number): string {
  const abs = Math.abs(value);
  if (!Number.isFinite(abs)) return '—';
  if (abs >= 1) return abs.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return String(Number(abs.toFixed(8)));
}

/** 对话框入参。 */
export interface ChartBacktestDialogProps {
  readonly slug: string;
  readonly t: Translate;
  readonly locale: LocaleId;
  /** 图上的标的与周期；标题里用来说明这份报告属于哪张图。 */
  readonly instrument: ChartInstrument;
  readonly timeframe: string;
  /** 画布上的指标（实时，不是文档里可能过时的那份）。 */
  readonly studies: readonly Study[];
  /** 重新读图文档：历史列表以它为准。 */
  readonly readDocument: () => Promise<ChartDocument>;
  /** 测试注入；缺省走真实接口。 */
  readonly api?: BacktestClient;
  readonly onClose: () => void;
}

/**
 * 回测对话框。
 * @param props - 见 {@link ChartBacktestDialogProps}。
 * @returns 由宿主 `Modal` 承载的对话框。
 */
export function ChartBacktestDialog(props: ChartBacktestDialogProps): ReactElement {
  const { t, locale, slug, instrument, timeframe, studies, readDocument, onClose } = props;
  // 稳定身份:每次渲染都新建一个客户端会让「读明细」的副作用每帧重跑一次。
  const api = useMemo(() => props.api ?? createBacktestApi(), [props.api]);
  const strategies = strategyOptionsOf(studies);
  const intraday = /^\d+$/.test(timeframe);
  const [study, setStudy] = useState(() => strategies[strategies.length - 1]?.id ?? '');
  const [fromDay, setFromDay] = useState(() => dayOf(Date.now() - 365 * 86_400_000));
  const [toDay, setToDay] = useState(() => dayOf(Date.now()));
  const [reports, setReports] = useState<readonly Report[]>([]);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | undefined>(undefined);
  const [warning, setWarning] = useState<string | undefined>(undefined);
  const [detail, setDetail] = useState<ChartBacktestDetail | undefined>(undefined);
  const [detailError, setDetailError] = useState<string | undefined>(undefined);
  const [detailNonce, setDetailNonce] = useState(0);
  const equityRef = useRef<HTMLDivElement | null>(null);
  const equityHandle = useRef<EquityChartHandle | undefined>(undefined);

  const today = dayOf(Date.now());
  /** 预设区间:按天数倒推;两个输入框都匹配时高亮。 */
  const presets = [
    { id: '3m', label: t('chart.backtest.range.months3'), days: 90 },
    { id: '1y', label: t('chart.backtest.range.year1'), days: 365 },
  ];
  const activePreset = presets.find((preset) => fromDay === dayOf(Date.now() - preset.days * 86_400_000) && toDay === today);

  const refreshReports = async (): Promise<readonly Report[]> => {
    try {
      const document = await readDocument();
      // 同名的重复运行会追加两份同 id 的报告:列表按 id 去重,保留最新那份。
      const next = [...document.reports]
        .sort((left, right) => ordering(right) - ordering(left))
        .filter((report, index, all) => all.findIndex((one) => one.id === report.id) === index);
      setReports(next);
      return next;
    } catch {
      setReports([]);
      return [];
    }
  };

  useEffect(() => {
    void refreshReports();
    // 只在打开时读一次;运行成功后再读一次拿新报告。
  }, []);

  useEffect(() => {
    if (selected === undefined) {
      setDetail(undefined);
      return;
    }
    let cancelled = false;
    setDetail(undefined);
    setDetailError(undefined);
    void api.read(slug, selected).then((next) => {
      if (!cancelled) setDetail(next);
    }).catch((error: unknown) => {
      if (!cancelled) setDetailError(describeError(error));
    });
    return () => { cancelled = true; };
  }, [api, selected, slug, detailNonce]);

  useEffect(() => {
    const container = equityRef.current;
    if (container === null || detail === undefined || detail.equity.length < 2) return undefined;
    let cancelled = false;
    void mountEquityChart(container, {
      points: detail.equity.map((point) => ({ at: point.time, equity: point.value })),
      locale: locale === 'zh' ? 'zh' : 'en',
      formatValue: (value) => formatMoney(value, ''),
      guides: [{
        price: detail.initialCash,
        label: t('chart.backtest.initialCash'),
        color: '#2da44e',
      }],
    }).then((mounted) => {
      if (cancelled) { mounted.destroy(); return; }
      equityHandle.current = mounted;
    }).catch(() => {
      // Vela 不可用时指标与成交表仍然可读。
    });
    return () => {
      cancelled = true;
      equityHandle.current?.destroy();
      equityHandle.current = undefined;
    };
  }, [detail, locale, t]);

  const run = async (): Promise<void> => {
    const from = instantOf(fromDay, false);
    const to = instantOf(toDay, true);
    if (study === '') return;
    if (!validDay(fromDay) || !validDay(toDay)) {
      setRunError(t('chart.backtest.range.bad'));
      return;
    }
    if (from !== undefined && to !== undefined && from > to) {
      setRunError(t('chart.backtest.range.empty'));
      return;
    }
    setRunning(true);
    setRunError(undefined);
    setWarning(undefined);
    let summary: ChartBacktestRun;
    try {
      summary = await api.run({
        slug,
        study,
        ...(from === undefined ? {} : { from }),
        ...(to === undefined ? {} : { to }),
      });
    } catch (error) {
      setRunError(t('chart.backtest.runFailed', { message: describeError(error) }));
      setRunning(false);
      return;
    }
    setRunning(false);
    if (!summary.reportAppended) setWarning(summary.warning ?? t('chart.backtest.reportMissing'));
    await refreshReports();
    if (summary.name !== '') setSelected(summary.name);
    window.dispatchEvent(new CustomEvent(BACKTEST_REPORT_EVENT, {
      detail: {
        chart: summary.chart ?? slug,
        studyId: summary.studyId ?? study,
        name: summary.name,
      },
    }));
  };

  const applyPreset = (days: number | undefined): void => {
    setToDay(today);
    setFromDay(days === undefined ? '' : dayOf(Date.now() - days * 86_400_000));
  };
  const latestActive = fromDay.trim() === '' && toDay === today;

  const returnPct = detail?.metrics['totalReturnPct'];
  const drawdown = detail?.metrics['maxDrawdownPct'];
  const sharpe = detail?.metrics['sharpe'];
  const closedTrades = detail?.metrics['trades'];
  const finalEquity = detail?.metrics['finalEquity'];
  const modeText = detail === undefined
    ? '—'
    : detail.mode === 'strategy' ? t('chart.backtest.mode.strategy') : t('chart.backtest.mode.signal');

  return (
    <Modal
      open
      headless
      title={t('chart.backtest.title')}
      onClose={onClose}
      className="dsh-invest-backtest"
    >
      <div className="dsh-invest-backtest-content">
      <header className="dsh-invest-backtest-head">
        <div className="dsh-invest-backtest-heading">
          <h2>{t('chart.backtest.title')}</h2>
          <span>{`${instrument.ticker} · ${timeframeLabel(timeframe)}`}</span>
        </div>
        <button
          type="button"
          className="dsh-invest-backtest-close"
          aria-label={t('chart.backtest.close')}
          title={t('chart.backtest.close')}
          onClick={onClose}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </header>

      <div className="dsh-invest-backtest-body">
        <section className="dsh-invest-backtest-result">
          {selected === undefined ? (
            <div className="dsh-invest-backtest-placeholder is-centered">
              <p className="dsh-invest-backtest-placeholder-title">{t('chart.backtest.empty.title')}</p>
              <p className="dsh-invest-backtest-placeholder-body">{t('chart.backtest.empty.body')}</p>
            </div>
          ) : detailError !== undefined ? (
            <div className="dsh-invest-backtest-placeholder">
              <p className="dsh-invest-backtest-error" role="alert">
                {t('chart.backtest.detailFailed', { message: detailError })}
              </p>
              <button
                type="button"
                className="dsh-invest-dialog-button"
                onClick={() => { setDetailNonce((count) => count + 1); }}
              >
                {t('chart.backtest.retry')}
              </button>
            </div>
          ) : detail === undefined ? (
            <p className="dsh-invest-backtest-placeholder-body">{t('chart.backtest.loading')}</p>
          ) : (
            <>
              <div className="dsh-invest-backtest-verdict">
                <div className={`dsh-invest-backtest-return ${toneOf(returnPct)}`}>
                  <span>{t('chart.backtest.metric.totalReturn')}</span>
                  <strong data-testid="backtest-return">
                    {returnPct === undefined ? '—' : formatPct(returnPct)}
                  </strong>
                </div>
                <dl className="dsh-invest-backtest-capital">
                  <div>
                    <dt>{t('chart.backtest.metric.finalEquity')}</dt>
                    <dd>{finalEquity === undefined ? '—' : formatMoney(finalEquity, '')}</dd>
                  </div>
                  <div>
                    <dt>{t('chart.backtest.initialCash')}</dt>
                    <dd>{formatMoney(detail.initialCash, '')}</dd>
                  </div>
                </dl>
              </div>

              <div className="dsh-invest-backtest-equity" ref={equityRef} data-testid="backtest-equity" />

              <dl className="dsh-invest-backtest-stats" data-testid="backtest-metrics">
                <div>
                  <dt>{t('chart.backtest.metric.maxDrawdown')}</dt>
                  <dd>{drawdown === undefined ? '—' : `${drawdown.toFixed(2)}%`}</dd>
                </div>
                <div>
                  <dt>{t('chart.backtest.metric.sharpe')}</dt>
                  <dd>{sharpe === undefined ? '—' : sharpe.toFixed(2)}</dd>
                </div>
                <div>
                  <dt>{t('chart.backtest.metric.trades')}</dt>
                  <dd>{closedTrades === undefined ? '—' : String(Math.round(closedTrades))}</dd>
                </div>
                <div>
                  <dt>{t('chart.backtest.mode')}</dt>
                  <dd>{modeText}</dd>
                </div>
              </dl>

              <h3 className="dsh-invest-backtest-section-heading">{t('chart.backtest.trades')}</h3>
              {detail.trades.length === 0 ? (
                <p className="dsh-invest-backtest-placeholder-body">{t('chart.backtest.trades.empty')}</p>
              ) : (
                <div className="dsh-invest-backtest-trades">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('chart.backtest.trade.entry')}</th>
                        <th>{t('chart.backtest.trade.exit')}</th>
                        <th>{t('chart.backtest.trade.side')}</th>
                        <th className="is-number">{t('chart.backtest.trade.qty')}</th>
                        <th className="is-number">{t('chart.backtest.trade.pnl')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.trades.slice(-TRADE_ROWS).reverse().map((trade: ChartBacktestTrade) => {
                        const long = trade.qty > 0;
                        return (
                          <tr key={`${trade.entryTime}-${trade.exitTime ?? 0}`}>
                            <td>
                              <span className="dsh-invest-backtest-at">
                                {intraday ? formatDateTime(trade.entryTime, locale) : formatDate(trade.entryTime, locale)}
                              </span>
                              <span className="dsh-invest-backtest-px">{formatMoney(trade.entryPrice, '')}</span>
                            </td>
                            <td>
                              {trade.exitTime === undefined ? '—' : (
                                <>
                                  <span className="dsh-invest-backtest-at">
                                    {intraday ? formatDateTime(trade.exitTime, locale) : formatDate(trade.exitTime, locale)}
                                  </span>
                                  <span className="dsh-invest-backtest-px">{formatMoney(trade.exitPrice ?? 0, '')}</span>
                                </>
                              )}
                            </td>
                            <td className={long ? 'is-up' : 'is-down'}>
                              {long ? t('chart.backtest.side.long') : t('chart.backtest.side.short')}
                            </td>
                            <td className="is-number">{formatQty(trade.qty)}</td>
                            <td className={`is-number ${trade.pnl >= 0 ? 'is-up' : 'is-down'}`}>
                              {formatMoney(trade.pnl, '')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>

        <section className="dsh-invest-backtest-setup">
            {strategies.length === 0 ? (
              <p className="dsh-invest-backtest-hint">{t('chart.backtest.strategyEmpty')}</p>
            ) : (
              <>
                <label className="dsh-invest-backtest-field">
                  <span>{t('chart.backtest.strategy')}</span>
                  <select value={study} onChange={(event) => { setStudy(event.target.value); }}>
                    {strategies.map((option) => (
                      <option key={option.id} value={option.id}>{option.title}</option>
                    ))}
                  </select>
                </label>
                <div className="dsh-invest-backtest-presets">
                  {presets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`dsh-invest-backtest-preset${activePreset?.id === preset.id ? ' is-active' : ''}`}
                      onClick={() => { applyPreset(preset.days); }}
                    >
                      {preset.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`dsh-invest-backtest-preset${latestActive ? ' is-active' : ''}`}
                    onClick={() => { applyPreset(undefined); }}
                  >
                    {t('chart.backtest.range.latest')}
                  </button>
                </div>
                <label className="dsh-invest-backtest-field">
                  <span>{t('chart.backtest.from')}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="YYYY-MM-DD"
                    data-testid="backtest-from"
                    value={fromDay}
                    onChange={(event) => { setFromDay(event.target.value); }}
                  />
                </label>
                <label className="dsh-invest-backtest-field">
                  <span>{t('chart.backtest.to')}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="YYYY-MM-DD"
                    data-testid="backtest-to"
                    value={toDay}
                    onChange={(event) => { setToDay(event.target.value); }}
                  />
                </label>
                <p className="dsh-invest-backtest-note">{t('chart.backtest.rangeNote')}</p>
              </>
            )}
            <button
              type="button"
              className="dsh-invest-dialog-button dsh-invest-dialog-primary dsh-invest-backtest-run"
              data-modal-autofocus
              disabled={running || study === ''}
              onClick={() => { void run(); }}
            >
              {running ? t('chart.backtest.running') : t('chart.backtest.run')}
            </button>
            {runError === undefined ? null : (
              <p className="dsh-invest-backtest-error" role="alert">{runError}</p>
            )}
            {warning === undefined ? null : (
              <p className="dsh-invest-backtest-warning" role="status">{warning}</p>
            )}
        </section>

        <section className="dsh-invest-backtest-history">
            <h3 className="dsh-invest-backtest-section-heading">{t('chart.backtest.history')}</h3>
            {reports.length === 0 ? (
              <p className="dsh-invest-backtest-placeholder-body">{t('chart.backtest.history.empty')}</p>
            ) : (
              <ul>
                {reports.map((report) => {
                  const pct = report.metrics['totalReturnPct'];
                  return (
                    <li key={report.id}>
                      <button
                        type="button"
                        className={`dsh-invest-backtest-run-row${report.name === selected ? ' is-active' : ''}`}
                        title={report.name}
                        onClick={() => { setSelected(report.name); }}
                      >
                        <span className="dsh-invest-backtest-run-name">
                          {runTimeOf(report.createdAt ?? report.source.to, locale)}
                        </span>
                        <span className={`dsh-invest-backtest-run-return ${toneOf(pct)}`}>
                          {pct === undefined ? '—' : formatPct(pct)}
                        </span>
                        <span className="dsh-invest-backtest-run-range">{rangeOf(report)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
        </section>
      </div>
      </div>
    </Modal>
  );
}
