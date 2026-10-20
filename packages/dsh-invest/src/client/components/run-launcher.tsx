/**
 * 运行启动器:同一个弹窗里选「实时 / 模拟盘」或「历史回测」。
 *
 * 两个模式都落到同一种实体上:
 * - live 创建并启动一条 Run,成功后把 id 交给页面去打开;
 * - backtest 让 host 把回测结果落成一条 `kind: 'backtest'` 的 Run(引擎结果写进
 *   result.json),成功后同样打开它。旧 host 没有持久化路由时才退回临时结果 ——
 *   没有 Run 可打开,把用户带到一个不存在的 id 比留在弹窗里更糟。
 *
 * 不伪造数据:没有引擎/数据源/标的/账户时按钮禁用并逐项说明原因,费用与滑点只画
 * 引擎估算返回的数字(拿不到就是 `—`,不是 0)。
 *
 * @module dsh-invest/client/components/run-launcher
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { BacktestCostEstimate, BacktestEngineInfo, BacktestRunResult } from '../../shared/backtest/engines.ts';
import type { Translate } from '../i18n.ts';
import type { TradingApi } from '../trading-api.ts';
import { messageOf } from '../trading-errors.ts';
import type { StrategyView } from '../trading-workspace.ts';
import { useFocusTrap } from './focus-trap.ts';

/** 启动器的两种模式。 */
export type RunLauncherMode = 'live' | 'backtest';

/** 校验列表的一行;只陈述本次真的能确认的事实。 */
export interface RunLauncherCheck {
  readonly id: 'engine' | 'source' | 'account' | 'instrument';
  readonly ok: boolean;
  readonly note: string;
}

/** 入参。 */
export interface RunLauncherProps {
  readonly t: Translate;
  readonly api: TradingApi;
  readonly strategy: StrategyView;
  /** 初始模式;弹窗内部可以切换。缺省回测(策略详情与列表的运行入口都靠它)。 */
  readonly mode?: RunLauncherMode;
  readonly onClose: () => void;
  /** 创建成功后调用:live 是已启动的 Run,backtest 是已落盘的 Run。 */
  readonly onStarted: (runId: string) => void;
}

/** 一项成本缺失时的占位符(与交易页其它缺失值同一套记号)。 */
const MISSING = '—';

/**
 * 校验行的标题。
 * @param t - 翻译函数。
 * @param id - 行 id。
 * @returns 该行的标题文案。
 */
function checkLabelOf(t: Translate, id: RunLauncherCheck['id']): string {
  if (id === 'engine') return t('trading.backtest.engine');
  if (id === 'source') return t('trading.backtest.sources');
  if (id === 'account') return t('trading.run.account');
  return t('trading.backtest.instrument');
}

/**
 * 运行弹窗。
 * @param props - 见 {@link RunLauncherProps}。
 * @returns 对话框。
 */
export function RunLauncher({ t, api, strategy, mode: initialMode = 'backtest', onClose, onStarted }: RunLauncherProps): ReactElement {
  const [mode, setMode] = useState<RunLauncherMode>(initialMode);
  const [engines, setEngines] = useState<readonly BacktestEngineInfo[]>([]);
  const [cash, setCash] = useState('10000');
  const [timeframe, setTimeframe] = useState('1h');
  const [source, setSource] = useState<string | undefined>(() => strategy.dataProviderIds[0]?.toUpperCase());
  const [accountId, setAccountId] = useState<string | undefined>(() => strategy.accounts[0]?.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  /*
   * 实盘 + 自动模式会在启动瞬间开始下单,host 因此要求调用方带上一次**人类**的明确
   * 确认(allowed-once)。这份勾选就是那一次确认:没有它不派发启动请求。
   */
  const [liveApproved, setLiveApproved] = useState(false);
  const [result, setResult] = useState<BacktestRunResult | undefined>(undefined);
  const [estimate, setEstimate] = useState<BacktestCostEstimate | undefined>(undefined);
  const [estimateError, setEstimateError] = useState<string | undefined>(undefined);
  /*
   * 创建成功但启动失败时记下那条 Run:再点「开始」只会又建一条(host 回 run-active),
   * 所以主按钮改由「打开已创建的 Run」接管。
   */
  const [createdRunId, setCreatedRunId] = useState<string | undefined>(undefined);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(overlayRef);

  /* 创建请求进行中不关弹窗:关掉既看不到错误,也会把成功回调丢到已卸载的组件上。 */
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); };
  }, [busy, onClose]);

  useEffect(() => {
    if (api.listBacktestEngines === undefined) return undefined;
    let cancelled = false;
    void api.listBacktestEngines().then((next) => { if (!cancelled) setEngines(next); }).catch((caught: unknown) => {
      if (!cancelled) setError(messageOf(caught, t));
    });
    return () => { cancelled = true; };
  }, [api]);

  const availableSources = [...new Set(engines.flatMap((item) => item.sources))];
  const effectiveSource = source ?? availableSources[0];
  const sources = effectiveSource === undefined ? [] : [effectiveSource];
  const selectableSources = source === undefined || availableSources.includes(source) ? availableSources : [source, ...availableSources];
  const engine = engines.find((item) => sources.length > 0 && sources.every((entry) => item.sources.includes(entry)));
  const instrument = strategy.accounts.flatMap((account) => account.limits.symbolAllowlist ?? [])[0];
  const account = strategy.accounts.find((item) => item.id === accountId);
  const canRun = engine !== undefined && account !== undefined && instrument !== undefined
    && api.readBars !== undefined
    && (api.runBacktestAsRun !== undefined || api.runBacktest !== undefined)
    && Number(cash) > 0;
  const canStart = account !== undefined;
  /* 与 host 的判据逐字一致:只有 live + autonomous 才需要 allowed-once。 */
  const needsLiveApproval = account !== undefined && account.mode === 'live' && account.defaultRiskMode === 'autonomous';

  /*
   * 估算跟着「哪一个引擎覆盖这一组数据源」走;数据源换了就要重新问引擎,不能沿用
   * 上一组的数字(那是把不同的成本模型画成同一个)。
   */
  const estimateKey = engine === undefined ? '' : sources.join(',');
  useEffect(() => {
    const estimateBacktest = api.estimateBacktest;
    if (estimateKey === '' || estimateBacktest === undefined) {
      setEstimate(undefined);
      setEstimateError(undefined);
      return undefined;
    }
    let cancelled = false;
    setEstimate(undefined);
    setEstimateError(undefined);
    void estimateBacktest({ sources: estimateKey.split(',') }).then((next) => {
      // 估算成功后把上一次的失败说明收起来:留着它会让「已经算出来了」和「算不出来」同屏。
      if (!cancelled) { setEstimate(next); setEstimateError(undefined); }
    }).catch((caught: unknown) => {
      if (!cancelled) setEstimateError(messageOf(caught, t));
    });
    return () => { cancelled = true; };
  }, [api, estimateKey]);

  const checks: readonly RunLauncherCheck[] = [
    { id: 'engine', ok: engine !== undefined, note: engine?.label ?? t('trading.backtest.noEngine') },
    ...(sources.length === 0
      ? [{ id: 'source' as const, ok: false, note: t('trading.run.check.noSource') }]
      : sources.map((entry) => ({ id: 'source' as const, ok: engine !== undefined, note: entry }))),
    ...(strategy.accounts.length === 0
      ? [{ id: 'account' as const, ok: false, note: t('trading.run.check.noAccount') }]
      : strategy.accounts.map((item) => ({ id: 'account' as const, ok: true, note: item.label }))),
    { id: 'instrument', ok: instrument !== undefined, note: instrument ?? t('trading.run.check.noInstrument') },
  ];

  async function runBacktest(): Promise<void> {
    if (!canRun || engine === undefined || instrument === undefined || account === undefined) return;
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
      const persist = api.runBacktestAsRun;
      if (persist === undefined) {
        // 旧 host:只能留在弹窗里画这次临时计算的结果。
        setResult(await api.runBacktest!({ sources, bars, initialCash: Number(cash) }));
        return;
      }
      const created = await persist({
        portfolioId: strategy.portfolio.id,
        accountId: account.id,
        // 与 live 同一套命名规则:同名 Run 在同一 Portfolio 里会撞 slug。
        name: `${strategy.name} · Backtest ${strategy.runs.length + 1}`,
        sources,
        bars,
        initialCash: Number(cash),
      });
      onStarted(created.run.id);
      onClose();
    } catch (caught) {
      setError(messageOf(caught, t));
    } finally {
      setBusy(false);
    }
  }

  async function startRun(): Promise<void> {
    if (account === undefined) return;
    setBusy(true);
    setError(undefined);
    try {
      const run = await api.createRun({
        portfolioId: strategy.portfolio.id,
        accountId: account.id,
        // 名字按「策略 + 第几条」生成:同名 Run 在同一个 Portfolio 里会被 host 拒绝
        // (slug-taken),序号让它默认就是可用的。
        name: `${strategy.name} · Run ${strategy.runs.length + 1}`,
        riskMode: account.defaultRiskMode,
      });
      setCreatedRunId(run.id);
      if (needsLiveApproval) await api.startRun(run.id, 'allowed-once');
      else await api.startRun(run.id);
      onStarted(run.id);
    } catch (caught) {
      setError(messageOf(caught, t));
    } finally {
      setBusy(false);
    }
  }

  function costOf(value: number | undefined): string {
    return value === undefined ? MISSING : `${value} bps`;
  }

  // 两个来源共用同一条告警:估算失败不该冒充成运行失败,但两条同时说也没有意义。
  const alert = error ?? estimateError;

  /*
   * portal 到 body:交易页根开了 container-type,它因此成了 fixed 后代的包含块 ——
   * 留在树里,遮罩就只盖住侧栏那一栏。
   */
  return createPortal(
    <div ref={overlayRef} className="dsh-invest-backtest-overlay" role="dialog" aria-modal="true" aria-label={t('trading.run.title')}>
      <section className="dsh-invest-backtest-card">
        <header>
          <h2>{t('trading.run.title')}</h2>
          <button type="button" aria-label={t('trading.run.close')} onClick={onClose}><X size={12} aria-hidden="true" /></button>
        </header>
        {alert === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{alert}</p>}
        <div className="dsh-invest-run-modes" role="group" aria-label={t('trading.run.title')}>
          <button type="button" className="dsh-invest-run-mode" data-mode="live" aria-pressed={mode === 'live'} onClick={() => { setMode('live'); }}>
            <strong>{t('trading.run.mode.live')}</strong>
            <small>{t('trading.run.mode.liveHint')}</small>
          </button>
          <button type="button" className="dsh-invest-run-mode" data-mode="backtest" aria-pressed={mode === 'backtest'} onClick={() => { setMode('backtest'); }}>
            <strong>{t('trading.run.mode.backtest')}</strong>
            <small>{t('trading.run.mode.backtestHint')}</small>
          </button>
        </div>
        {mode === 'live' ? (
          <div className="dsh-invest-run-live">
            <div className="dsh-invest-run-accounts" role="group" aria-label={t('trading.run.account')}>
              {strategy.accounts.map((item) => (
                <button key={item.id} type="button" className="dsh-invest-run-account" data-account={item.id} aria-pressed={item.id === accountId} onClick={() => { setAccountId(item.id); setLiveApproved(false); }}>
                  {item.label}
                </button>
              ))}
            </div>
            {strategy.accounts.length === 0 ? <p className="dsh-invest-trade-muted">{t('trading.run.empty')}</p> : null}
            {/*
              * live 不需要回测引擎,所以这里只有账户这一项校验;引擎/标的那些行是回测
              * 面板的事 —— 把回测的条件画在 live 上会让人以为实盘也要先装引擎。
              */}
            <div className="dsh-invest-run-checks" role="group" aria-label={t('trading.run.checks')}>
              <div className="dsh-invest-run-check" data-check="account" data-ok={String(strategy.accounts.length > 0)}>
                <span aria-hidden="true">{strategy.accounts.length > 0 ? '✓' : '!'}</span>
                <span>{checkLabelOf(t, 'account')}</span>
                <small>{strategy.accounts.length === 0 ? t('trading.run.check.noAccount') : strategy.accounts.map((item) => item.label).join(' · ')}</small>
              </div>
            </div>
            {/* 实盘 + 自动模式:启动即下单。确认必须是勾选(不是默认值),否则禁用启动。 */}
            {needsLiveApproval ? (
              <label className="dsh-invest-run-approval">
                <input type="checkbox" data-testid="run-live-approval" checked={liveApproved} onChange={(event) => { setLiveApproved(event.target.checked); }} />
                <span>{t('trading.run.confirmLive')}</span>
              </label>
            ) : null}
            {/* 已经建出 Run 之后只让用户处理那一条,不再提供「再建一条」的入口。 */}
            <button type="button" className="dsh-invest-run-start" disabled={!canStart || busy || createdRunId !== undefined || (needsLiveApproval && !liveApproved)} onClick={() => { void startRun(); }}>{t(busy ? 'trading.run.starting' : 'trading.run.start')}</button>
            {createdRunId === undefined ? null : (
              <button type="button" className="dsh-invest-run-open" onClick={() => { onStarted(createdRunId); }}>{t('trading.run.openCreated')}</button>
            )}
            <p className="dsh-invest-trade-muted">{t('trading.run.mode.liveHint')}</p>
          </div>
        ) : (
          <div className="dsh-invest-run-backtest">
            <div className="dsh-invest-run-checks" role="group" aria-label={t('trading.run.checks')}>
              {checks.map((check, index) => (
                <div key={`${check.id}-${index}`} className="dsh-invest-run-check" data-check={check.id} data-ok={String(check.ok)}>
                  <span aria-hidden="true">{check.ok ? '✓' : '!'}</span>
                  <span>{checkLabelOf(t, check.id)}</span>
                  {check.id === 'source' && selectableSources.length > 0
                    ? <select aria-label={t('trading.backtest.sources')} value={effectiveSource} onChange={(event) => { setSource(event.target.value); }}>{selectableSources.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</select>
                    : <small>{check.note}</small>}
                </div>
              ))}
            </div>
            <dl className="dsh-invest-run-metrics">
              <div data-metric="fee"><dt>{t('trading.run.fee')}</dt><dd>{costOf(estimate?.feeBps)}</dd></div>
              <div data-metric="slippage"><dt>{t('trading.run.slippage')}</dt><dd>{costOf(estimate?.slippageBps)}</dd></div>
            </dl>
            <p className="dsh-invest-trade-muted">{t('trading.run.engineNote')}</p>
            <div className="dsh-invest-backtest-form">
              <label>{t('trading.backtest.timeframe')}<select value={timeframe} onChange={(event) => { setTimeframe(event.target.value); }}><option value="1h">1h</option><option value="4h">4h</option><option value="1d">1d</option></select></label>
              <label>{t('trading.backtest.initialCash')}<input value={cash} inputMode="decimal" onChange={(event) => { setCash(event.target.value); }} /></label>
              <button type="button" disabled={!canRun || busy} onClick={() => { void runBacktest(); }}>{t(busy ? 'trading.backtest.running' : 'trading.backtest.run')}</button>
            </div>
            {/* 只有旧 host(没有 `/backtest/runs`)才会走到这块临时结果;新 host 直接打开 Run 页。 */}
            {result === undefined ? null : (
              <dl className="dsh-invest-backtest-result">
                <div><dt>{t('trading.backtest.finalEquity')}</dt><dd>{result.finalEquity.toFixed(2)}</dd></div>
                <div><dt>{t('trading.metric.pnl')}</dt><dd data-tone={result.pnl >= 0 ? 'up' : 'down'}>{result.pnl.toFixed(2)} ({result.pnlPct.toFixed(2)}%)</dd></div>
                <div><dt>{t('trading.backtest.maxDrawdown')}</dt><dd>{result.maxDrawdownPct.toFixed(2)}%</dd></div>
                <div><dt>{t('trading.backtest.trades')}</dt><dd>{result.trades.length}</dd></div>
              </dl>
            )}
            <p className="dsh-invest-trade-muted">{t('trading.backtest.note')}</p>
          </div>
        )}
      </section>
    </div>,
    document.body,
  );
}
