/**
 * 运行启动器:同一个弹窗里选「实时 / 模拟盘」或「历史回测」。
 *
 * 两个模式都落到同一种实体上:
 * - live 创建并启动一条 Executor Session,成功后把 id 交给页面去打开;
 * - backtest 让 host 把回测结果落成一条 `kind: 'backtest'` 的 Executor Session(引擎结果写进
 *   result.json),成功后同样打开它。旧 host 没有持久化路由时才退回临时结果 ——
 *   没有 Executor Session 可打开,把用户带到一个不存在的 id 比留在弹窗里更糟。
 *
 * **回测校验策略自身的配置,不在弹窗里重新配**(输入 67):数据源来自
 * `strategy.dataProviderIds`,账户/标的来自策略已绑定的账户。弹窗只**展示**它们,
 * 不满足就禁用启动并给出原因。
 *
 * 不伪造数据:费用与滑点只画引擎估算返回的数字(拿不到就是 `—`,不是 0),并且是
 * 只读的 —— 它们由选中的引擎从本地数据算出来,不是人肉填的输入框。
 *
 * @module dsh-invest/client/components/session-launcher
 */

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { RefreshCw, X } from 'lucide-react';
import type { BacktestCostEstimate, BacktestEngineInfo, BacktestExecutorSessionResult } from '../../shared/backtest/engines.ts';
import type { Translate } from '../i18n.ts';
import type { ExecutorInfo, ExecutorPageInfo, ExecutorPageOptions, TradingApi } from '../trading-api.ts';
import { useExecutorPager } from '../executor-pager.ts';
import { DEFAULT_CLOCK_EVERY_MS } from 'dsh-invest-executor-session-format';
import { createExecutorSession } from '../executor-session-api.ts';
import { riskLimitsOf, executionForAccount, type CreateExecutorSessionExecution, type TradingAccount } from '../../shared/trading/index.ts';
import { messageOf } from '../trading-errors.ts';
import type { StrategyView } from '../trading-workspace.ts';
import type { InstallationView } from '../downloads-api.ts';
import { DEFAULT_LOCALE, resolveText, type LocaleId } from '../../shared/locale.ts';
import { sourceLabel } from '../trading-format.ts';
import { RiskRuleMissingDialog, isRiskRuleMissing } from './risk-rule-missing.tsx';

/** 启动器的两种模式。 */
export type ExecutorSessionLauncherMode = 'live' | 'backtest';

/** 校验列表的一行;只陈述本次真的能确认的事实。 */
export interface ExecutorSessionLauncherCheck {
  readonly id: 'engine' | 'source' | 'account' | 'instrument' | 'range';
  readonly ok: boolean;
  readonly note: string;
}

/** 入参。 */
export interface ExecutorSessionLauncherProps {
  readonly t: Translate;
  readonly api: TradingApi;
  readonly strategy: StrategyView;
  /**
   * 工作区里的全部交易账户。
   *
   * 策略不绑账户(见 0.2.1):账户是这次 Executor Session 的执行目标,所以弹窗必须拿到账户列表,
   * 不能只从策略的既有 Executor Session 里反查 —— 新策略一个 Executor Session 都没有。缺省时退回策略视图上
   * 那份派生账户(单独挂载组件的旧调用方),页面始终传全量列表。
   */
  readonly accounts?: readonly TradingAccount[];
  /** 初始模式;**默认停在「实时 / 模拟盘」**,回测是用户的显式选择(输入 66)。 */
  readonly mode?: ExecutorSessionLauncherMode;
  readonly onClose: () => void;
  /** 创建成功后调用:live 是已启动的 Executor Session,backtest 是已落盘的 Executor Session。 */
  readonly onStarted: (executorSessionId: string) => void;
  /** 源 id → 当前语言的 label（来自 `/sources`）；缺省时显示 id。 */
  readonly sourceLabels?: Readonly<Record<string, string>>;
  /** 已安装、可用的本地模拟执行器；undefined = 旧调用方，不做过滤。 */
  readonly availableExecutors?: readonly InstallationView[];
  /** 全不可用时跳转管理页；缺省不显示按钮。 */
  readonly onOpenSimulator?: () => void;
}

/** 一项成本缺失时的占位符(与交易页其它缺失值同一套记号)。 */
const MISSING = '—';

/** 回测默认看最近 30 天。范围本身仍由用户可改,这里只是初始值。 */
const DEFAULT_RANGE_MS = 30 * 24 * 60 * 60 * 1000;

/** 一个时刻 → `yyyy-mm-dd`(UTC;K 线时间戳是绝对时刻)。 */
function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** 执行会话 id；没有 crypto.randomUUID 的旧运行时用随机串兜底。 */
function newExecutorSessionId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  const tail = uuid === undefined ? Math.random().toString(36).slice(2, 14) : uuid.replaceAll('-', '').slice(0, 12);
  return `es_${tail}`;
}

/** 日期输入 → epoch ms;非法或空返回 undefined。 */
function instantOf(day: string, endOfDay: boolean): number | undefined {
  if (day.trim() === '') return undefined;
  const value = Date.parse(`${day}T${endOfDay ? '23:59:59' : '00:00:00'}Z`);
  return Number.isFinite(value) ? value : undefined;
}

/**
 * 校验行的标题。
 * @param t - 翻译函数。
 * @param id - 行 id。
 * @returns 该行的标题文案。
 */
function checkLabelOf(t: Translate, id: ExecutorSessionLauncherCheck['id']): string {
  if (id === 'engine') return t('trading.backtest.engine');
  if (id === 'source') return t('trading.backtest.sources');
  if (id === 'account') return t('trading.session.account');
  if (id === 'range') return t('trading.backtest.startDate');
  return t('trading.backtest.instrument');
}

/** 品种展示名（未识别时保留原值）。 */
function marketTypeLabel(t: Translate, marketType: string): string {
  switch (marketType) {
    case 'spot': return t('simulator.marketType.spot');
    case 'linear-usdt': return t('simulator.marketType.linear');
    case 'inverse-btc': return t('simulator.marketType.inverse');
    case 'perp': return t('simulator.marketType.perp');
    case 'future': return t('simulator.marketType.future');
    case 'option': return t('simulator.marketType.option');
    case 'stock': return t('simulator.marketType.stock');
    default: return marketType;
  }
}

/**
 * 运行弹窗。
 * @param props - 见 {@link ExecutorSessionLauncherProps}。
 * @returns 对话框。
 */
export function ExecutorSessionLauncher({ t, api, strategy, accounts: providedAccounts, mode: initialMode = 'live', onClose, onStarted, sourceLabels, availableExecutors, onOpenSimulator }: ExecutorSessionLauncherProps): ReactElement {
  // 账户列表里没有 paper：paper 的账本属于每条 Executor Session，不在这里选全局账户。
  const accounts = (providedAccounts ?? strategy.accounts).filter((item) => item.mode !== 'paper');
  const [mode, setMode] = useState<ExecutorSessionLauncherMode>(initialMode);
  /* 默认选策略上一次用过的账户;没有 Executor Session 的新策略退回账户列表第一个。 */
  const [selectedAccountId, setSelectedAccountId] = useState<string>(() => strategy.accounts[0]?.id ?? (providedAccounts ?? [])[0]?.id ?? '');
  /**
   * paper 的账户属于每条 Executor Session，所以这里选的是**执行后端**与起始资金，而不是一个
   * 全局 paper 账户；选中后由 host 在创建 Executor Session 时生成隐藏的 `paper:<executorSessionId>`。
   */
  /*
   * paper 执行器清单可能 200+ 行：只取第一页（20），空闲预取下一页，弹窗里的
   * 「加载更多」/聚焦 select 时再追加。旧 host 没有分页字段时退回全量。
   */
  const executorPageFetcher = useCallback(async (request: ExecutorPageOptions): Promise<ExecutorPageInfo> => {
    if (typeof api.listExecutorsPage === 'function') return api.listExecutorsPage({ ...request, mode: 'paper' });
    if (typeof api.listExecutors !== 'function') return { executors: [], hasNext: false };
    return { executors: (await api.listExecutors()).filter((item) => (item.mode ?? item.id.split(':')[0]) === 'paper'), hasNext: false };
  }, [api]);
  const executorPager = useExecutorPager(executorPageFetcher, { pageSize: 20, mode: 'paper' });
  const [paperExecutorIds, setPaperExecutorIds] = useState<readonly string[]>([]);
  const [paperCash, setPaperCash] = useState('10000');
  const [paperLeverage, setPaperLeverage] = useState('');
  const [engines, setEngines] = useState<readonly BacktestEngineInfo[]>([]);
  const [cash, setCash] = useState('10000');
  const [timeframe, setTimeframe] = useState('1h');
  const [startDate, setStartDate] = useState(() => dayOf(Date.now() - DEFAULT_RANGE_MS));
  const [endDate, setEndDate] = useState(() => dayOf(Date.now()));
  const [estimateNonce, setEstimateNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  /*
   * 实盘 + 自动模式会在启动瞬间开始下单,host 因此要求调用方带上一次**人类**的明确
   * 确认(allowed-once)。这份勾选就是那一次确认:没有它不派发启动请求。
   */
  const [liveApproved, setLiveApproved] = useState(false);
  const [result, setResult] = useState<BacktestExecutorSessionResult | undefined>(undefined);
  const [estimate, setEstimate] = useState<BacktestCostEstimate | undefined>(undefined);
  const [estimateError, setEstimateError] = useState<string | undefined>(undefined);
  /*
   * 创建成功但启动失败时记下那条 Executor Session:再点「开始」只会又建一条(host 回 session-active),
   * 所以主按钮停用,改由「打开已创建的 Executor Session」接管。
   */
  const [createdExecutorSessionId, setCreatedExecutorSessionId] = useState<string | undefined>(undefined);
  const [missingRule, setMissingRule] = useState<{ readonly executorSessionId: string; readonly ruleId: string } | undefined>(undefined);
  useEffect(() => {
    if (api.listBacktestEngines === undefined) return undefined;
    let cancelled = false;
    void api.listBacktestEngines().then((next) => { if (!cancelled) setEngines(next); }).catch((caught: unknown) => {
      if (!cancelled) setError(messageOf(caught, t));
    });
  return () => { cancelled = true; };
  }, [api, t]);

  /*
   * 数据源/账户/标的全部来自策略配置。数据源 id 在引擎注册表里是大写常量
   * (`BINANCE`),策略里存的是小写 provider id,所以展示与匹配都用同一套大写。
   */
  const sources = [...new Set(strategy.dataProviderIds.map((id) => id.trim().toUpperCase()).filter((id) => id !== ''))];
  const engine = engines.find((item) => sources.length > 0 && sources.every((entry) => item.sources.includes(entry)));
  // 账户是 Executor Session 的执行目标:用户在这里选,默认沿用策略上一次用过的那个。
  const account = accounts.find((item) => item.id === selectedAccountId) ?? accounts[0];
  /*
   * 执行器列表用 /executors 的全量：安装/湖只决定「详情跳哪、标的是哪个」，
   * 不该把还没下过数据的执行器从列表里藏掉 —— 用户要看到全部可模拟的执行器。
   */
  const paperExecutors = executorPager.executors.filter((item) => (item.mode ?? item.id.split(':')[0]) === 'paper');
  const paperSelected = paperExecutors.filter((item) => paperExecutorIds.includes(item.id));
  const paperExecutor = paperSelected[0];
  const selectedInstallation = paperExecutor === undefined
    ? undefined
    : (availableExecutors?.find((item) => item.paperExecutorId === paperExecutor.id)
      /*
       * 湖的 `paperExecutorId` 是从 `venue:marketType` 拼出来的，执行器 id 却可能沿用
       * 旧市场段（`paper:binance:usdm`）；对不上时按执行器自己的市场键找回同一行。
       */
      ?? (paperExecutor.venue === undefined || paperExecutor.marketType === undefined
        ? undefined
        : availableExecutors?.find((item) => item.id === `${paperExecutor.venue}:${paperExecutor.marketType}`)));
  const paperHasPerp = paperSelected.some((item) => item.supportsLeverage ?? item.market === 'perp');
  const paperTarget = paperSelected.length > 0;
  const paperCashOk = !paperTarget || Number(paperCash) > 0;
  const paperLeverageOk = !paperTarget || !paperHasPerp
    || paperLeverage.trim() === '' || (Number(paperLeverage) >= 1 && Number(paperLeverage) <= 125);
  const instrument = riskLimitsOf(strategy.strategy.riskRuleConfig).symbolAllowlist[0];
  const from = instantOf(startDate, false);
  const to = instantOf(endDate, true);
  const datesOk = from !== undefined && to !== undefined && to > from;
  const cashOk = Number(cash) > 0;
  const canRun = engine !== undefined && instrument !== undefined
    && api.readBars !== undefined
    && (api.runBacktestAsExecutorSession !== undefined || api.runBacktest !== undefined)
    && datesOk && cashOk;
  const canStart = (account !== undefined || paperTarget) && createdExecutorSessionId === undefined && !busy
    && paperCashOk && paperLeverageOk;
  /* 与 host 的判据逐字一致:只有 live + autonomous 才需要 allowed-once。 */
  const riskRuleId = strategy.strategy.riskRuleId ?? account?.defaultRiskRuleId ?? (paperTarget ? 'full-access' : 'human-approval');
  const needsLiveApproval = !paperTarget && account !== undefined && account.mode === 'live' && riskRuleId === 'full-access';
  const hasTarget = account !== undefined || paperTarget;

  /*
   * 估算跟着「哪一个引擎覆盖这一组数据源」走;范围/刷新只决定重新问一次,不改变
   * 数据源本身。数据源换了就要重新问引擎,不能沿用上一组的数字。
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
  }, [api, estimateKey, estimateNonce, t]);

  const checks: readonly ExecutorSessionLauncherCheck[] = [
    { id: 'engine', ok: engine !== undefined, note: engine === undefined ? t('trading.backtest.noEngine') : `${engine.label} · ${engine.sources.map((entry) => sourceLabel(entry, sourceLabels)).join(', ')}` },
    ...(sources.length === 0
      ? [{ id: 'source' as const, ok: false, note: t('trading.session.check.noSource') }]
      : sources.map((entry) => ({ id: 'source' as const, ok: engine !== undefined, note: entry }))),
    { id: 'instrument', ok: instrument !== undefined, note: instrument ?? t('trading.session.check.noInstrument') },
    { id: 'range', ok: datesOk, note: datesOk ? `${startDate} → ${endDate}` : t('trading.backtest.badRange') },
  ];

  async function runBacktest(): Promise<void> {
    if (!canRun || engine === undefined || instrument === undefined || from === undefined || to === undefined) return;
    setBusy(true);
    setError(undefined);
    setResult(undefined);
    try {
      const bars = await api.readBars!({
        venue: sources[0]!.toLowerCase(),
        ticker: instrument.replace('/', ''),
        timeframe,
        // 30 天 × 1h 是 720 根,比默认的 500 大;上限由行情路由校验(5000)。
        limit: 1000,
        from,
        to,
      });
      const createRecord = api.createExecutorBacktest;
      if (createRecord !== undefined && api.runBacktest !== undefined) {
        const result = await api.runBacktest({ sources, bars, initialCash: Number(cash) });
        const created = await createRecord({
          name: `${strategy.name} · Backtest ${strategy.executorSessions.length + 1}`,
          strategyId: strategy.strategy.id,
          engineId: result.engineId,
          initialCash: result.initialCash,
          finalEquity: result.finalEquity,
          pnl: result.pnl,
          pnlPct: result.pnlPct,
          maxDrawdownPct: result.maxDrawdownPct,
          ...(instrument === undefined ? {} : { instrumentId: instrument }),
          trades: result.trades,
        });
        onStarted(created.executorSessionId);
        onClose();
        return;
      }
      const persist = api.runBacktestAsExecutorSession;
      if (persist === undefined) {
        // 旧 host:只能留在弹窗里画这次临时计算的结果。
        setResult(await api.runBacktest!({ sources, bars, initialCash: Number(cash) }));
        return;
      }
      const created = await persist({
        strategyId: strategy.strategy.id,
        // 与 live 同一套命名规则:同名 Executor Session 在同一 Strategy 里会撞 slug。
        name: `${strategy.name} · Backtest ${strategy.executorSessions.length + 1}`,
        ...(instrument === undefined ? {} : { instrumentId: instrument }),
        sources,
        bars,
        initialCash: Number(cash),
      });
      onStarted(created.executorSession.id);
      onClose();
    } catch (caught) {
      setError(messageOf(caught, t));
    } finally {
      setBusy(false);
    }
  }

  /**
   * 新执行会话的唯一创建路径：直接写 session.v1.jsonl，不再经过旧 TradingRuntime。
   * 没有 Executor Session 可启动的第二跳 —— create 返回时 loop 已经 attach。
   */
  /**
   * 账户对应的执行器信息（venue/kind）。paper 清单只装 paper；live/testnet 账户的
   * executorId 不一定在已加载页里，所以按 id 精确查一页，旧 host 才退回全量。
   */
  const resolveExecutorInfo = useCallback(async (executorId: string): Promise<ExecutorInfo | undefined> => {
    if (typeof api.listExecutorsPage === 'function') {
      try {
        const page = await api.listExecutorsPage({ q: executorId, limit: 5 });
        const hit = page.executors.find((item) => item.id === executorId);
        if (hit !== undefined) return hit;
      } catch {
        // 查不到就退回全量，与旧 host 同一条路。
      }
    }
    if (typeof api.listExecutors !== 'function') return undefined;
    return (await api.listExecutors().catch(() => [])).find((item) => item.id === executorId);
  }, [api]);

  async function startExecutorSession(): Promise<void> {
    if (!hasTarget) return;
    setBusy(true);
    setError(undefined);
    try {
      const executorSessionId = newExecutorSessionId();
      const executors = paperTarget
        ? paperSelected.map((target) => {
          const pluginId = target.venue ?? target.source ?? target.id.split(':')[1] ?? 'unknown';
          const venue = target.venue ?? target.id.split(':')[1] ?? 'unknown';
          const kind = target.kind ?? target.marketType ?? (target.market === 'perp' ? 'perp' : 'spot');
          const leverage = (target.supportsLeverage ?? target.market === 'perp') && paperLeverage.trim() !== ''
            ? Number(paperLeverage)
            : undefined;
          return {
            executorId: target.id,
            pluginId,
            kind,
            mode: 'paper' as const,
            accountId: `paper:${executorSessionId}:${target.id.replaceAll(':', '-')}`,
            venue,
            accountRef: `paper:${executorSessionId}:${target.id}`,
            initialCash: Number(paperCash),
            ...(leverage === undefined ? {} : { leverage }),
          };
        })
        : await (async () => {
          const info = await resolveExecutorInfo(account!.executorId);
          const pluginId = info?.venue ?? account!.executorId.split(':')[1] ?? 'unknown';
          return [{
            executorId: account!.executorId,
            pluginId,
            kind: info?.kind ?? info?.marketType ?? 'spot',
            mode: account!.mode === 'testnet' ? 'testnet' as const : 'live' as const,
            accountId: account!.id,
            venue: info?.venue ?? account!.executorId.split(':')[1] ?? 'unknown',
            accountRef: account!.id,
          }];
        })();
      const riskMode = strategy.strategy.riskRuleId ?? account?.defaultRiskRuleId ?? (paperTarget ? 'full-access' : 'human-approval');
      const created = await createExecutorSession({
        sessionId: executorSessionId,
        by: 'human',
        accounts: executors,
        scheduler: { kind: 'every', everyMs: DEFAULT_CLOCK_EVERY_MS },
        riskMode,
        policies: { risk: { version: 1, value: { mode: riskMode, limits: riskLimitsOf(strategy.strategy.riskRuleConfig) } } },
        ...(strategy.strategy.attachedSessionId === undefined ? {} : { agentSessionId: strategy.strategy.attachedSessionId }),
        strategyId: strategy.strategy.id,
      });
      setCreatedExecutorSessionId(created.executorSessionId);
      onStarted(created.executorSessionId);
      onClose();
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
  async function confirmFallback(): Promise<void> {
  if (missingRule === undefined) return;
  setBusy(true);
  setError(undefined);
  try {
    if (needsLiveApproval) await api.startExecutorSession(missingRule.executorSessionId, 'allowed-once', 'human-approval');
    else await api.startExecutorSession(missingRule.executorSessionId, undefined, 'human-approval');
    setMissingRule(undefined);
    onStarted(missingRule.executorSessionId);
  } catch (caught) {
    setError(messageOf(caught, t));
    setMissingRule(undefined);
  } finally {
    setBusy(false);
  }
}


  const alert = error ?? estimateError;

  /*
   * footer 左侧的禁用原因:只说**下一个**要满足的条件,不把四五行校验重复一遍。
   * 顺序与 checks 的阅读顺序一致。
   */
  const capabilityReason = api.readBars === undefined
    ? t('trading.session.check.noBars')
    : (api.runBacktestAsExecutorSession === undefined && api.runBacktest === undefined ? t('trading.session.check.noBacktest') : '');
  const disabledReason = mode === 'live'
    ? !hasTarget
      ? t('trading.session.check.noAccount')
      : !paperCashOk ? t('trading.backtest.badCash')
        : !paperLeverageOk ? t('trading.session.paperLeverage')
          : needsLiveApproval && !liveApproved ? t('trading.session.confirmLive') : ''
    : !cashOk ? t('trading.backtest.badCash')
      : !datesOk ? t('trading.backtest.badRange')
        : (checks.find((check) => !check.ok)?.note ?? capabilityReason);
  const startDisabled = mode === 'live' ? !canStart || (needsLiveApproval && !liveApproved) : !canRun;

  /*
   * 宿主 `Modal` 负责 portal 到 body:交易页根开了 container-type,它因此成了
   * fixed 后代的包含块 —— 留在树里,遮罩就只盖住侧栏那一栏。
   */
  return (
    <Modal
      open
      headless
      title={t('trading.session.title')}
      // 创建请求进行中不关弹窗:关掉既看不到错误,也会把成功回调丢到已卸载的组件上。
      onClose={() => { if (!busy) onClose(); }}
      className="dsh-invest-backtest-card"
    >
        <header>
          <h2>{t('trading.session.title')}</h2>
          <button type="button" aria-label={t('trading.session.close')} disabled={busy} onClick={onClose}><X size={12} aria-hidden="true" /></button>
        </header>
        <p className="dsh-invest-session-subject">{strategy.name} · strategies/{strategy.slug}</p>
        {alert === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{alert}</p>}
        <div className="dsh-invest-session-modes" role="group" aria-label={t('trading.session.title')}>
          <button type="button" className="dsh-invest-session-mode" data-mode="live" aria-pressed={mode === 'live'} onClick={() => { setMode('live'); }}>
            <strong>{t('trading.session.mode.live')}</strong>
            <small>{t('trading.session.mode.liveHint')}</small>
          </button>
          <button type="button" className="dsh-invest-session-mode" data-mode="backtest" aria-pressed={mode === 'backtest'} onClick={() => { setMode('backtest'); }}>
            <strong>{t('trading.session.mode.backtest')}</strong>
            <small>{t('trading.session.mode.backtestHint')}</small>
          </button>
        </div>

        {mode === 'live' ? (
          <div className="dsh-invest-session-live">
            <p className="dsh-invest-session-note">{t('trading.session.accountFromStrategy')}</p>
            {/* 账户只读展示:管理/改配置在设置页,这里只选「用策略里哪个账户」的既定结果。 */}
            <div className="dsh-invest-session-accounts" role="radiogroup" aria-label={t('trading.session.account')}>
              {accounts.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  className="dsh-invest-session-account"
                  data-account={item.id}
                  data-active={item.id === account?.id ? 'true' : 'false'}
                  aria-checked={item.id === account?.id}
                  onClick={() => { setSelectedAccountId(item.id); setPaperExecutorIds([]); }}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {!executorPager.loading && availableExecutors !== undefined && paperExecutors.length === 0 ? (
              <div className="dsh-invest-session-empty" data-testid="session-empty-simulator">
                <strong>{t('trading.session.emptySimulator')}</strong>
                {onOpenSimulator === undefined ? null : (
                  <button type="button" className="dsh-invest-session-open-simulator" onClick={() => { onOpenSimulator(); }}>{t('trading.session.openSimulator')}</button>
                )}
              </div>
            ) : accounts.length === 0 && paperExecutors.length === 0 ? <p className="dsh-invest-trade-muted">{t('trading.session.empty')}</p> : null}
            {paperTarget && selectedInstallation !== undefined ? (
              <div className="dsh-invest-session-targets" data-testid="session-targets">
                <div><span>{t('trading.session.fact.exchange')}</span><strong>{sourceLabels?.[selectedInstallation.venue] ?? selectedInstallation.venue}</strong></div>
                <div><span>{t('trading.session.fact.market')}</span><strong>{sourceLabels?.[selectedInstallation.venue] ?? selectedInstallation.venue}</strong></div>
                <div><span>{t('trading.session.fact.product')}</span><strong>{marketTypeLabel(t, selectedInstallation.marketType)}</strong></div>
                <div><span>{t('trading.session.fact.instrument')}</span><strong>{instrument ?? '—'}</strong></div>
              </div>
            ) : null}
            {paperExecutors.length > 0 ? (
              <div className="dsh-invest-session-paper" data-testid="session-paper">
                <label>
                  <span>{t('trading.session.paperExecutor')}</span>
                  <select
                    data-testid="session-paper-executor"
                    multiple
                    size={Math.min(4, Math.max(2, paperExecutors.length))}
                    value={[...paperExecutorIds]}
                    onChange={(event) => { setPaperExecutorIds(Array.from(event.target.selectedOptions).map((option) => option.value)); }}
                    onFocus={() => { if (executorPager.hasNext) executorPager.loadMore(); }}
                  >
                    <option value="">—</option>
                    {paperExecutors.map((item) => {
                      const locale: LocaleId = t.locale ?? DEFAULT_LOCALE;
                      const venue = item.label === undefined ? item.venue ?? item.id : resolveText(item.label, locale);
                      const product = marketTypeLabel(t, item.marketType ?? item.market ?? '');
                      return <option key={item.id} value={item.id}>{product === '' ? venue : `${venue} · ${product}`}</option>;
                    })}
                  </select>
                </label>
                {executorPager.hasNext ? (
                  <button
                    type="button"
                    className="dsh-invest-session-paper-more"
                    data-testid="session-paper-more"
                    disabled={executorPager.loading}
                    onClick={executorPager.loadMore}
                  >
                    {executorPager.loading ? t('simulator.loading') : t('downloads.symbol.more')}
                  </button>
                ) : null}
                {executorPager.error === undefined ? null : <p className="dsh-invest-trade-muted" role="alert">{executorPager.error}</p>}
                {paperTarget ? (
                  <>
                    <label>
                      <span>{t('trading.session.paperCash')}</span>
                      <input data-testid="session-paper-cash" value={paperCash} onChange={(event) => { setPaperCash(event.target.value); }} inputMode="decimal" />
                    </label>
                    {paperHasPerp ? (
                      <label>
                        <span>{t('trading.session.paperLeverage')}</span>
                        <input data-testid="session-paper-leverage" value={paperLeverage} onChange={(event) => { setPaperLeverage(event.target.value); }} inputMode="numeric" placeholder="1" />
                      </label>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}
            {/*
              * live 不需要回测引擎,所以这里只有账户这一项校验;引擎/标的那些行是回测
              * 面板的事 —— 把回测的条件画在 live 上会让人以为实盘也要先装引擎。
              */}
            <div className="dsh-invest-session-checks" role="group" aria-label={t('trading.session.checks')}>
              <div className="dsh-invest-session-check" data-check="account" data-ok={String(hasTarget)}>
                <span aria-hidden="true">{hasTarget ? '✓' : '!'}</span>
                <span>{checkLabelOf(t, 'account')}</span>
                <small>{hasTarget ? (paperTarget ? paperExecutor!.id : account!.label) : t('trading.session.check.noAccount')}</small>
              </div>
            </div>
            {/* 实盘 + 自动模式:启动即下单。确认必须是勾选(不是默认值),否则禁用启动。 */}
            {needsLiveApproval ? (
              <label className="dsh-invest-session-approval">
                <input type="checkbox" data-testid="session-live-approval" checked={liveApproved} onChange={(event) => { setLiveApproved(event.target.checked); }} />
                <span>{t('trading.session.confirmLive')}</span>
              </label>
            ) : null}
            <p className="dsh-invest-session-note">{t('trading.session.liveAttach')}</p>
          </div>
        ) : (
          <div className="dsh-invest-session-backtest">
            <div className="dsh-invest-session-checks" role="group" aria-label={t('trading.session.checks')}>
              {checks.map((check, index) => (
                <div key={`${check.id}-${index}`} className="dsh-invest-session-check" data-check={check.id} data-ok={String(check.ok)}>
                  <span aria-hidden="true">{check.ok ? '✓' : '!'}</span>
                  <span>{checkLabelOf(t, check.id)}</span>
                  <small>{check.note}</small>
                </div>
              ))}
            </div>
            <div className="dsh-invest-session-costs">
              <dl className="dsh-invest-session-metrics">
                <div data-metric="fee"><dt>{t('trading.session.fee')}</dt><dd>{costOf(estimate?.feeBps)}</dd></div>
                <div data-metric="slippage"><dt>{t('trading.session.slippage')}</dt><dd>{costOf(estimate?.slippageBps)}</dd></div>
              </dl>
              {/* 费用/滑点由引擎从本地数据算;人只能让它重算一次,不能手填。 */}
              <button type="button" className="dsh-invest-session-refresh" title={t('trading.backtest.refreshCost')} aria-label={t('trading.backtest.refreshCost')} onClick={() => { setEstimateNonce((value) => value + 1); }}><RefreshCw size={11} aria-hidden="true" /></button>
            </div>
            <p className="dsh-invest-trade-muted">{t('trading.session.engineNote')}</p>
            <div className="dsh-invest-backtest-form">
              <label>{t('trading.backtest.startDate')}<input type="date" data-testid="backtest-start" value={startDate} onChange={(event) => { setStartDate(event.target.value); }} /></label>
              <label>{t('trading.backtest.endDate')}<input type="date" data-testid="backtest-end" value={endDate} onChange={(event) => { setEndDate(event.target.value); }} /></label>
              <label>{t('trading.backtest.initialCash')}<input data-testid="backtest-cash" value={cash} inputMode="decimal" onChange={(event) => { setCash(event.target.value); }} /></label>
              <label>{t('trading.backtest.timeframe')}<select data-testid="backtest-timeframe" value={timeframe} onChange={(event) => { setTimeframe(event.target.value); }}><option value="1h">1h</option><option value="4h">4h</option><option value="1d">1d</option></select></label>
            </div>
            {/* 只有旧 host(没有 `/backtest/sessions`)才会走到这块临时结果;新 host 直接打开 Executor Session 页。 */}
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

        <footer className="dsh-invest-session-footer">
          {/* 禁用原因在左、动作在右:按钮为什么不能点不需要用户逐个校验项去猜。 */}
          <span className="dsh-invest-session-reason" data-testid="session-disabled-reason">{busy ? '' : disabledReason}</span>
          {/* 已经建出 Executor Session 之后只让用户处理那一条,不再提供「再建一条」的入口。 */}
          {createdExecutorSessionId === undefined ? null : (
            <button type="button" className="dsh-invest-session-open" onClick={() => { onStarted(createdExecutorSessionId); }}>{t('trading.session.openCreated')}</button>
          )}
          <button type="button" onClick={onClose} disabled={busy}>{t('trading.session.cancel')}</button>
          <button
            type="button"
            className="dsh-invest-session-start"
            disabled={startDisabled}
            onClick={() => { if (mode === 'live') void startExecutorSession(); else void runBacktest(); }}
          >
            {t(mode === 'live'
              ? (busy ? 'trading.session.starting' : 'trading.session.start')
              : (busy ? 'trading.backtest.running' : 'trading.backtest.run'))}
          </button>
        </footer>
        {missingRule === undefined ? null : (
          <RiskRuleMissingDialog
            t={t}
            ruleId={missingRule.ruleId}
            onConfirm={() => { void confirmFallback(); }}
            onCancel={() => { setMissingRule(undefined); }}
          />
        )}
    </Modal>
  );
}
