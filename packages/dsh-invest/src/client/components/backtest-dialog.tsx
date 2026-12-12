/**
 * 图表页的回测对话框：选图上的策略指标、定区间、运行、看结果与历史。
 *
 * 脚本来源是图上已有的 `strategy()` 指标（Pine 编辑器负责写）。这里不重建编辑器，
 * 也不在客户端算指标：期末净值、收益率、回撤、夏普与成交笔数都取宿主结算的
 * `result.json`，客户端只负责排版。
 *
 * @module dsh-invest/client/components/backtest-dialog
 */

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { X } from 'lucide-react';
import type { ChartDocument, Report, Study } from '../../shared/document.ts';
import type { LocaleId } from '../../shared/locale.ts';
import { describeError } from '../../shared/errors.ts';
import type { Translate } from '../i18n.ts';
import {
  createBacktestApi,
  type BacktestClient,
  type ChartBacktestDetail,
  type ChartBacktestRun,
  type ChartBacktestTrade,
} from '../backtest-api.ts';
import { mountEquityChart, type EquityChartHandle } from '../chart/equity-chart.ts';
import { formatDate, formatMoney, formatPct } from '../trading-format.ts';

/** 顶格的 `strategy(` 声明,与宿主入口的判定一致。 */
const STRATEGY_DECLARATION = /(^|\n)[ \t]*strategy\s*\(/;
/** 声明里的策略名:下拉里用它,不依赖 Vela 给指标起的标题。 */
const STRATEGY_TITLE = /(?:^|\n)[ \t]*strategy\s*\(\s*["']([^"']+)["']/;

/** 一条能回测的指标。 */
export interface BacktestStrategyOption {
  readonly id: string;
  readonly title: string;
}

/** 从文档/画布上的指标里挑出策略脚本。 */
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
  const value = Date.parse(`${day}T${endOfDay ? '23:59:59' : '00:00:00'}Z`);
  return Number.isFinite(value) ? value : undefined;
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

/** 指标条的六项。 */
function metricItems(detail: ChartBacktestDetail, t: Translate): { key: string; label: string; value: string }[] {
  const finalEquity = detail.metrics['finalEquity'];
  const totalReturn = detail.metrics['totalReturnPct'];
  const drawdown = detail.metrics['maxDrawdownPct'];
  const sharpe = detail.metrics['sharpe'];
  const trades = detail.metrics['trades'];
  return [
    { key: 'equity', label: t('chart.backtest.metric.finalEquity'), value: finalEquity === undefined ? '—' : formatMoney(finalEquity, '') },
    { key: 'return', label: t('chart.backtest.metric.totalReturn'), value: totalReturn === undefined ? '—' : formatPct(totalReturn) },
    { key: 'drawdown', label: t('chart.backtest.metric.maxDrawdown'), value: drawdown === undefined ? '—' : `${drawdown.toFixed(2)}%` },
    { key: 'sharpe', label: t('chart.backtest.metric.sharpe'), value: sharpe === undefined ? '—' : sharpe.toFixed(2) },
    { key: 'trades', label: t('chart.backtest.metric.trades'), value: trades === undefined ? '—' : String(Math.round(trades)) },
    { key: 'cash', label: t('chart.backtest.initialCash'), value: formatMoney(detail.initialCash, '') },
  ];
}

/** 成交表最多渲染多少行:更早的成交在 result.json 里,这里不铺满整屏。 */
const TRADE_ROWS = 50;

/** 对话框入参。 */
export interface ChartBacktestDialogProps {
  readonly slug: string;
  readonly t: Translate;
  readonly locale: LocaleId;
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
  const { t, locale, slug, studies, readDocument, onClose } = props;
  // 稳定身份:每次渲染都新建一个客户端会让「读明细」的副作用每帧重跑一次。
  const api = useMemo(() => props.api ?? createBacktestApi(), [props.api]);
  const strategies = strategyOptionsOf(studies);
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

  const refreshReports = async (): Promise<readonly Report[]> => {
    try {
      const document = await readDocument();
      const next = [...document.reports].sort((left, right) => ordering(right) - ordering(left));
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
  };

  const metrics = detail === undefined ? [] : metricItems(detail, t);

  return (
    <Modal
      open
      title={t('chart.backtest.title')}
      closeLabel={t('chart.backtest.close')}
      onClose={onClose}
      className="dsh-invest-backtest"
      contentClassName="dsh-invest-backtest-content"
      footer={(
        <>
          <button type="button" className="dsh-invest-dialog-button" onClick={onClose}>
            {t('chart.backtest.close')}
          </button>
          <button
            type="button"
            className="dsh-invest-dialog-button dsh-invest-dialog-primary"
            data-modal-autofocus
            disabled={running || study === ''}
            onClick={() => { void run(); }}
          >
            {running ? t('chart.backtest.running') : t('chart.backtest.run')}
          </button>
        </>
      )}
    >
      <div className="dsh-invest-backtest-body">
        <section className="dsh-invest-backtest-form">
          {strategies.length === 0 ? (
            <p className="dsh-invest-backtest-empty">{t('chart.backtest.strategyEmpty')}</p>
          ) : (
            <label className="dsh-invest-backtest-field">
              <span>{t('chart.backtest.strategy')}</span>
              <select value={study} onChange={(event) => { setStudy(event.target.value); }}>
                {strategies.map((option) => (
                  <option key={option.id} value={option.id}>{option.title}</option>
                ))}
              </select>
            </label>
          )}
          <div className="dsh-invest-backtest-dates">
            <label className="dsh-invest-backtest-field">
              <span>{t('chart.backtest.from')}</span>
              <input type="date" value={fromDay} onChange={(event) => { setFromDay(event.target.value); }} />
            </label>
            <label className="dsh-invest-backtest-field">
              <span>{t('chart.backtest.to')}</span>
              <input type="date" value={toDay} onChange={(event) => { setToDay(event.target.value); }} />
            </label>
          </div>
          <p className="dsh-invest-backtest-note">{t('chart.backtest.rangeNote')}</p>
          {runError === undefined ? null : (
            <p className="dsh-invest-backtest-error" role="alert">{runError}</p>
          )}
          {warning === undefined ? null : (
            <p className="dsh-invest-backtest-warning">{warning}</p>
          )}
        </section>

        <section className="dsh-invest-backtest-result">
          {selected === undefined ? (
            <p className="dsh-invest-backtest-empty">{t('chart.backtest.result.empty')}</p>
          ) : detailError !== undefined ? (
            <div className="dsh-invest-backtest-error-block">
              <p className="dsh-invest-backtest-error">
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
            <p className="dsh-invest-backtest-empty">{t('chart.backtest.loading')}</p>
          ) : (
            <>
              <div className="dsh-invest-backtest-metrics" data-testid="backtest-metrics">
                {metrics.map((item) => (
                  <div className="dsh-invest-backtest-metric" key={item.key}>
                    <span>{item.label}</span>
                    <strong>{item.value}</strong>
                  </div>
                ))}
                <div className="dsh-invest-backtest-metric is-wide">
                  <span>{t('chart.backtest.mode')}</span>
                  <strong>{detail.mode === 'strategy' ? t('chart.backtest.mode.strategy') : t('chart.backtest.mode.signal')}</strong>
                </div>
              </div>
              <div className="dsh-invest-backtest-equity" ref={equityRef} data-testid="backtest-equity" />
              <h4 className="dsh-invest-backtest-heading">{t('chart.backtest.trades')}</h4>
              {detail.trades.length === 0 ? (
                <p className="dsh-invest-backtest-empty">{t('chart.backtest.trades.empty')}</p>
              ) : (
                <div className="dsh-invest-backtest-trades">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('chart.backtest.trade.entry')}</th>
                        <th>{t('chart.backtest.trade.exit')}</th>
                        <th className="is-number">{t('chart.backtest.trade.qty')}</th>
                        <th className="is-number">{t('chart.backtest.trade.pnl')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.trades.slice(-TRADE_ROWS).reverse().map((trade: ChartBacktestTrade) => (
                        <tr key={`${trade.entryTime}-${trade.exitTime ?? 0}`}>
                          <td>{`${formatDate(trade.entryTime)} · ${formatMoney(trade.entryPrice, '')}`}</td>
                          <td>{trade.exitTime === undefined ? '—' : `${formatDate(trade.exitTime)} · ${formatMoney(trade.exitPrice ?? 0, '')}`}</td>
                          <td className="is-number">{trade.qty}</td>
                          <td className={`is-number ${trade.pnl >= 0 ? 'is-up' : 'is-down'}`}>
                            {formatMoney(trade.pnl, '')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>

        <aside className="dsh-invest-backtest-history">
          <h4 className="dsh-invest-backtest-heading">{t('chart.backtest.history')}</h4>
          {reports.length === 0 ? (
            <p className="dsh-invest-backtest-empty">{t('chart.backtest.history.empty')}</p>
          ) : (
            <ul>
              {reports.map((report) => (
                <li key={report.id}>
                  <button
                    type="button"
                    className={`dsh-invest-backtest-run${report.name === selected ? ' is-active' : ''}`}
                    onClick={() => { setSelected(report.name); }}
                  >
                    <span className="dsh-invest-backtest-run-name">
                      {report.name}
                      <em>{report.mode === 'strategy' ? t('chart.backtest.mode.strategy') : t('chart.backtest.mode.signal')}</em>
                    </span>
                    <span className="dsh-invest-backtest-run-range">{rangeOf(report)}</span>
                    <span className="dsh-invest-backtest-run-return">
                      {report.metrics['totalReturnPct'] === undefined
                        ? '—'
                        : formatPct(report.metrics['totalReturnPct'])}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </Modal>
  );
}
