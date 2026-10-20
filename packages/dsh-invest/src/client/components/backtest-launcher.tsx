/**
 * 回测启动器:从策略的数据源找到覆盖它的引擎,取本地 K 线并跑一次。
 *
 * 不伪造行情:没有数据源/引擎/标的时按钮禁用并说明原因。
 *
 * @module dsh-invest/client/components/backtest-launcher
 */

import { useEffect, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { BacktestEngineInfo, BacktestRunResult } from '../../shared/backtest/engines.ts';
import type { Translate } from '../i18n.ts';
import type { TradingApi } from '../trading-api.ts';
import type { StrategyView } from '../trading-workspace.ts';

/** 入参。 */
export interface BacktestLauncherProps {
  readonly t: Translate;
  readonly api: TradingApi;
  readonly strategy: StrategyView;
  readonly onClose: () => void;
}

/**
 * 回测弹窗。
 * @param props - 见 {@link BacktestLauncherProps}。
 * @returns 对话框。
 */
export function BacktestLauncher({ t, api, strategy, onClose }: BacktestLauncherProps): ReactElement {
  const [engines, setEngines] = useState<readonly BacktestEngineInfo[]>([]);
  const [cash, setCash] = useState('10000');
  const [timeframe, setTimeframe] = useState('1h');
  const [source, setSource] = useState<string | undefined>(() => strategy.dataProviderIds[0]?.toUpperCase());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [result, setResult] = useState<BacktestRunResult | undefined>(undefined);

  useEffect(() => {
    if (api.listBacktestEngines === undefined) return undefined;
    let cancelled = false;
    void api.listBacktestEngines().then((next) => { if (!cancelled) setEngines(next); }).catch((caught: unknown) => {
      if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught));
    });
    return () => { cancelled = true; };
  }, [api]);

  const availableSources = [...new Set(engines.flatMap((item) => item.sources))];
  const effectiveSource = source ?? availableSources[0];
  const sources = effectiveSource === undefined ? [] : [effectiveSource];
  const engine = engines.find((item) => sources.length > 0 && sources.every((entry) => item.sources.includes(entry)));
  const instrument = strategy.accounts.flatMap((account) => account.limits.symbolAllowlist ?? [])[0];
  const canRun = engine !== undefined && instrument !== undefined && api.readBars !== undefined && api.runBacktest !== undefined && Number(cash) > 0;

  async function run(): Promise<void> {
    if (!canRun || engine === undefined || instrument === undefined) return;
    setBusy(true);
    setError(undefined);
    setResult(undefined);
    try {
      const bars = await api.readBars!({
        venue: sources[0]!.toLowerCase(),
        ticker: instrument.replace('/', ''),
        timeframe,
        limit: 500,
      });
      setResult(await api.runBacktest!({ sources, bars, initialCash: Number(cash) }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  /*
   * portal 到 body:交易页根开了 container-type,它因此成了 fixed 后代的包含块 ——
   * 留在树里,遮罩就只盖住侧栏那一栏。
   */
  return createPortal(
    <div className="dsh-invest-backtest-overlay" role="dialog" aria-modal="true" aria-label={t('trading.backtest.title')}>
      <section className="dsh-invest-backtest-card">
        <header>
          <h2>{t('trading.backtest.title')}</h2>
          <button type="button" aria-label={t('trading.backtest.close')} onClick={onClose}><X size={12} aria-hidden="true" /></button>
        </header>
        {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
        <dl className="dsh-invest-backtest-facts">
          <div><dt>{t('trading.backtest.engine')}</dt><dd>{engine?.label ?? t('trading.backtest.noEngine')}</dd></div>
          <div><dt>{t('trading.backtest.sources')}</dt><dd>{availableSources.length === 0 ? '—' : <select aria-label={t('trading.backtest.sources')} value={effectiveSource} onChange={(event) => { setSource(event.target.value); }}>{availableSources.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</select>}</dd></div>
          <div><dt>{t('trading.backtest.instrument')}</dt><dd>{instrument ?? '—'}</dd></div>
        </dl>
        <div className="dsh-invest-backtest-form">
          <label>{t('trading.backtest.timeframe')}<select value={timeframe} onChange={(event) => { setTimeframe(event.target.value); }}><option value="1h">1h</option><option value="4h">4h</option><option value="1d">1d</option></select></label>
          <label>{t('trading.backtest.initialCash')}<input value={cash} inputMode="decimal" onChange={(event) => { setCash(event.target.value); }} /></label>
          <button type="button" disabled={!canRun || busy} onClick={() => { void run(); }}>{t(busy ? 'trading.backtest.running' : 'trading.backtest.run')}</button>
        </div>
        {result === undefined ? null : (
          <dl className="dsh-invest-backtest-result">
            <div><dt>{t('trading.backtest.finalEquity')}</dt><dd>{result.finalEquity.toFixed(2)}</dd></div>
            <div><dt>{t('trading.metric.pnl')}</dt><dd data-tone={result.pnl >= 0 ? 'up' : 'down'}>{result.pnl.toFixed(2)} ({result.pnlPct.toFixed(2)}%)</dd></div>
            <div><dt>{t('trading.backtest.maxDrawdown')}</dt><dd>{result.maxDrawdownPct.toFixed(2)}%</dd></div>
            <div><dt>{t('trading.backtest.trades')}</dt><dd>{result.trades.length}</dd></div>
          </dl>
        )}
        <p className="dsh-invest-trade-muted">{t('trading.backtest.note')}</p>
      </section>
    </div>,
    document.body,
  );
}
