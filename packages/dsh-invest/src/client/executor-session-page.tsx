import type { ActionCall, ExecutorSessionView } from 'dsh-invest-executor-api';
import { createSessionUiState, reduceSessionUi, type SessionUiAction, type SessionUiState, type TradeAccountStat } from 'dsh-invest-executor-session-ui';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import type { EquityPoint } from '../shared/trading/index.ts';
import { ExecutorSessionEquityChart } from './components/session-equity-chart.tsx';
import { ExecutorSessionSurface } from './executor-session.tsx';
import { controlExecutorSession, decideExecutorSessionApproval, readExecutorSessionView, setExecutorSessionApprovalPolicy, submitExecutorSessionAction, subscribeExecutorSessionView } from './executor-session-api.ts';
import { loadDepthLevels } from './executor-depth.ts';
import { fallbackTranslate, type Translate } from './i18n.ts';
import { withSessionHeader } from './session.ts';
import { openSymbolPicker } from './symbol-picker.ts';

export interface ExecutorSessionPageProps {
  readonly executorSessionId: string;
  /** 页面栈里的返回键；局部视图（底页/面板）不传。 */
  onBack?(): void;
  /** HTTP 不可用（旧部署/测试替身）时退回旧详情页；迁移成功后走新 surface。 */
  readonly fallback?: ReactNode;
  /** 标的搜索弹窗的文案；缺省用字典回退（英文）。 */
  readonly t?: Translate;
}

export function ExecutorSessionPage({ executorSessionId, onBack, fallback, t }: ExecutorSessionPageProps): ReactElement {
  /* 下面这三条文案是页面外壳的；正文的 t 由 SessionShell 再收一次并下传。 */
  const translate = t ?? fallbackTranslate;
  const [view, setView] = useState<ExecutorSessionView | undefined>(undefined);
  const [ui, setUi] = useState<SessionUiState | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [auxTick, setAuxTick] = useState(0);
  const [streamDown, setStreamDown] = useState(false);
  const [tradeStats, setTradeStats] = useState<Readonly<Record<string, TradeAccountStat>>>({});
  const [equityPoints, setEquityPoints] = useState<readonly EquityPoint[]>([]);
  const [equityLoading, setEquityLoading] = useState(true);
  const [equityError, setEquityError] = useState<string | undefined>(undefined);
  const [equityUnsupported, setEquityUnsupported] = useState(false);
  const [equityAttempt, setEquityAttempt] = useState(0);
  const [instruments, setInstruments] = useState<Readonly<Record<string, readonly { readonly symbol: string; readonly label?: string }[]>>>({});

  /* 主视图走 SSE；这个 3s 心跳只刷新权益/统计这类小接口。 */
  useEffect(() => {
    const timer = setInterval(() => { setAuxTick((value) => value + 1); }, 3_000);
    return () => { clearInterval(timer); };
  }, []);

  useEffect(() => {
    let alive = true;
    setError(undefined);
    readExecutorSessionView(executorSessionId).then((next) => {
      if (!alive) return;
      setView(next);
      setUi((current) => current ?? createSessionUiState({
        executorIds: next.executors.map((entry) => entry.executorId),
        accountIds: next.accounts.map((entry) => entry.accountId),
        pendingApprovalIds: next.approvals.filter((entry) => entry.outcome === undefined).map((entry) => entry.actionId),
      }));
    }).catch((reason: unknown) => {
      if (alive) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { alive = false; };
  }, [executorSessionId, nonce]);

  /*
   * 主视图的增量流：从首帧 asOfSeq 之后开始读；断线重连 3 次后降级为 15s 轮询。
   * 空日志（asOfSeq=0）不连 —— 没有事件可推，首帧快照就够。
   */
  useEffect(() => {
    if (view === undefined || view.asOfSeq === 0) return undefined;
    let alive = true;
    let stop: (() => void) | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const from = view.asOfSeq + 1;
    const connect = (): void => {
      stop = subscribeExecutorSessionView(executorSessionId, from, {
        onOpen: () => { failures = 0; if (alive) setStreamDown(false); },
        onView: (next) => { if (alive) { setView(next); setStreamDown(false); } },
        onPatch: (patch) => {
          if (alive) setView((current) => current === undefined ? current : ({ ...current, ...patch } as ExecutorSessionView));
        },
        onError: () => {
          if (!alive) return;
          failures += 1;
          if (failures < 3) retry = setTimeout(connect, 1_500);
          else setStreamDown(true);
        },
      });
    };
    connect();
    return () => {
      alive = false;
      stop?.();
      if (retry !== undefined) clearTimeout(retry);
    };
  }, [executorSessionId, view === undefined, view?.asOfSeq === 0]);

  /* 流不可用（老宿主/代理截断）时的慢轮询；比原来的 3s 全量快照轻。 */
  useEffect(() => {
    if (!streamDown) return undefined;
    const timer = setInterval(() => { setNonce((value) => value + 1); }, 15_000);
    return () => { clearInterval(timer); };
  }, [streamDown]);

  /*
   * 旧详情页的统计卡口径：账户汇总给出权益、盈亏、持仓市值与起始权益；
   * view 里没有「无持仓时的 0」，也没有起始权益。读不到就回退 view。
   */
  const accountKey = view?.accounts.map((account) => account.accountId).join(',') ?? '';
  useEffect(() => {
    const accounts = view?.accounts ?? [];
    if (accounts.length === 0) { setTradeStats({}); return undefined; }
    let alive = true;
    void Promise.all(accounts.map(async (account): Promise<readonly [string, TradeAccountStat] | undefined> => {
      try {
        const response = await fetch(`/dsh-invest/trading/accounts/${encodeURIComponent(account.accountId)}/summary?executorSessionId=${encodeURIComponent(executorSessionId)}`, { headers: withSessionHeader() });
        if (!response.ok) return undefined;
        const body = await response.json() as { summary?: Record<string, unknown> };
        const summary = body.summary;
        if (summary === undefined) return undefined;
        const equity = summary['equity'];
        const pnl = summary['pnl'];
        const dayPnl = summary['dayPnl'];
        const positionsValue = summary['positionsValue'];
        const startingEquity = summary['startingEquity'];
        if (typeof equity !== 'number' || typeof pnl !== 'number' || typeof dayPnl !== 'number' || typeof positionsValue !== 'number') return undefined;
        return [account.accountId, { equity, pnl, dayPnl, positionsValue, ...(typeof startingEquity === 'number' ? { startingEquity } : {}) }] as const;
      } catch {
        return undefined;
      }
    })).then((entries) => {
      if (!alive) return;
      const next: Record<string, TradeAccountStat> = {};
      for (const entry of entries) if (entry !== undefined) next[entry[0]] = entry[1];
      setTradeStats(next);
    });
    return () => { alive = false; };
    // view 里的账户集合变化才重读；轮询用 nonce 触发。
  }, [executorSessionId, auxTick, nonce, accountKey]);

  /*
   * 账户市值曲线：host 在 GET 时按需追加一个采样点，所以和视图同一轮轮询即可。
   * 曲线是 Vela 实例，留在 core（旧详情页同一个组件），会话 UI 只负责给它位置。
   */
  useEffect(() => {
    let alive = true;
    setEquityLoading(true);
    fetch(`/dsh-invest/trading/sessions/${encodeURIComponent(executorSessionId)}/equity?limit=500`, { headers: withSessionHeader() })
      .then(async (response) => {
        if (response.status === 404) {
          if (alive) { setEquityUnsupported(true); setEquityError(undefined); }
          return;
        }
        if (!response.ok) throw new Error(translate('executor.page.equityFailed', { status: response.status }));
        const body = await response.json() as { points?: readonly unknown[] };
        const points = (body.points ?? []).flatMap((entry): EquityPoint[] => {
          const point = entry as Record<string, unknown>;
          const at = point['at'];
          const equity = point['equity'];
          const cash = point['cash'];
          const positionsValue = point['positionsValue'];
          return typeof at === 'number' && typeof equity === 'number' && typeof cash === 'number' && typeof positionsValue === 'number'
            ? [{ at, equity, cash, positionsValue }]
            : [];
        });
        if (alive) { setEquityPoints(points); setEquityUnsupported(false); setEquityError(undefined); }
      })
      .catch((reason: unknown) => {
        if (alive) setEquityError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => { if (alive) setEquityLoading(false); });
    return () => { alive = false; };
  }, [executorSessionId, auxTick, nonce, equityAttempt]);

  useEffect(() => {
    if (view === undefined) return;
    for (const executor of view.executors) {
      if (instruments[executor.pluginId] !== undefined) continue;
      void (async () => {
        const headers = withSessionHeader();
        const catalog = await fetch(`/dsh-invest/catalog/search?venues=${encodeURIComponent(executor.pluginId)}&limit=80`, { headers })
          .then(async (response) => response.ok ? await response.json() as { rows?: readonly { ticker: string; description?: string; name?: string }[] } : { rows: [] })
          .catch(() => ({ rows: [] as readonly { ticker: string; description?: string; name?: string }[] }));
        let rows = catalog.rows ?? [];
        if (rows.length === 0) {
          const data = await fetch(`/dsh-invest/data/${encodeURIComponent(executor.pluginId)}/symbols`, { headers })
            .then(async (response) => response.ok ? await response.json() as { symbols?: readonly { ticker: string; description?: string }[] } : { symbols: [] })
            .catch(() => ({ symbols: [] as readonly { ticker: string; description?: string }[] }));
          rows = data.symbols ?? [];
        }
        setInstruments((current) => current[executor.pluginId] !== undefined ? current : {
          ...current,
          [executor.pluginId]: rows.map((row) => ({ symbol: row.ticker, ...(row.description ?? row.name ? { label: row.description ?? row.name } : {}) })),
        });
      })();
    }
  }, [view, instruments]);

  if (error !== undefined) {
    if (fallback !== undefined) return (
      <>
        <p className="dsh-invest-executor-session-page-error" role="status">{translate('executor.page.fallbackNotice', { error })}</p>
        {fallback}
      </>
    );
    return (
      <div className="dsh-invest-executor-session-page-error" role="alert">
        <p>{translate('executor.page.loadFailed', { error })}</p>
        <button type="button" onClick={() => setNonce((value) => value + 1)}>{translate('retry')}</button>
      </div>
    );
  }

  if (view === undefined || ui === undefined) {
    return <p className="dsh-invest-executor-session-page-loading">{translate('executor.page.loading')}</p>;
  }

  const onUi = (action: SessionUiAction): void => { setUi((current) => current === undefined ? current : reduceSessionUi(current, action)); };
  const onSubmitTicket = (call: ActionCall): void => {
    setBusy(true);
    void submitExecutorSessionAction(executorSessionId, call)
      .then(() => setNonce((value) => value + 1))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setBusy(false));
  };
  const surfaceView = {
    ...view,
    actions: view.actions.map((action) => {
      if (action.target.kind !== 'executor') return action;
      const targetId = action.target.executorId;
      const executor = view.executors.find((entry) => entry.executorId === targetId);
      const list = executor === undefined ? undefined : instruments[executor.pluginId];
      return list === undefined || list.length === 0
        ? action
        : { ...action, capabilities: { ...action.capabilities, instruments: list } };
    }),
  };
  const onDecideApproval = (actionId: string, outcome: 'approved' | 'rejected'): void => {
    setBusy(true);
    void decideExecutorSessionApproval(executorSessionId, actionId, outcome)
      .then(() => setNonce((value) => value + 1))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setBusy(false));
  };
  const onApprovalPolicy = (actionId: string, policy: 'auto-reject' | 'auto-accept' | 'agent'): void => {
    void setExecutorSessionApprovalPolicy(executorSessionId, actionId, policy)
      .then(() => setNonce((value) => value + 1))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
  };
  const control = (action: 'pause' | 'resume' | 'stop'): void => {
    setBusy(true);
    void controlExecutorSession(executorSessionId, action)
      .then(() => setNonce((value) => value + 1))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setBusy(false));
  };
  const loadBook = (venue: string, instrument: string) => loadDepthLevels(fetch, venue, instrument);
  const pickSymbol = (venue: string, current: string, kind: string): Promise<string | undefined> =>
    openSymbolPicker({ venue, current, kind, t: t ?? fallbackTranslate });
  return (
    <div className="dsh-invest-session-page dsh-invest-executor-session-page" data-executor-session-page>
      <ExecutorSessionSurface t={translate} view={surfaceView} ui={ui} onUi={onUi} {...(onBack === undefined ? {} : { onBack })} tradeStats={tradeStats} equityCard={<ExecutorSessionEquityChart
      t={t ?? fallbackTranslate}
      points={equityPoints}
      loading={equityLoading}
      {...(equityUnsupported ? { unsupported: true } : {})}
      {...(equityError === undefined ? {} : { error: equityError })}
      onRetry={() => { setEquityAttempt((value) => value + 1); }}
    />} onDecideApproval={onDecideApproval} onApprovalPolicy={onApprovalPolicy} onPause={view.status === 'running' || view.status === 'paused' ? () => control(view.status === 'paused' ? 'resume' : 'pause') : undefined} onStop={view.status === 'stopped' || view.status === 'failed' ? undefined : () => control('stop')} onSubmitTicket={onSubmitTicket} busy={busy} now={() => Date.now()} loadBook={loadBook} pickSymbol={pickSymbol} />
    </div>
  );
}
