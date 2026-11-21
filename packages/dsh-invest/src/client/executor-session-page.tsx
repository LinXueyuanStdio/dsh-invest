import type { ActionCall, ExecutorSessionView } from 'dsh-invest-executor-api';
import { createSessionUiState, reduceSessionUi, type SessionUiAction, type SessionUiState } from 'dsh-invest-executor-session-ui';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { ExecutorSessionSurface } from './executor-session.tsx';
import { controlExecutorSession, decideExecutorSessionApproval, readExecutorSessionView, submitExecutorSessionAction } from './executor-session-api.ts';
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
  const [view, setView] = useState<ExecutorSessionView | undefined>(undefined);
  const [ui, setUi] = useState<SessionUiState | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [instruments, setInstruments] = useState<Readonly<Record<string, readonly { readonly symbol: string; readonly label?: string }[]>>>({});

  useEffect(() => {
    const timer = setInterval(() => { setNonce((value) => value + 1); }, 3_000);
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
        <p className="dsh-invest-executor-session-page-error" role="status">迁移后的执行会话读取失败（{error}），当前显示旧详情。</p>
        {fallback}
      </>
    );
    return (
      <div className="dsh-invest-executor-session-page-error" role="alert">
        <p>执行会话读取失败：{error}</p>
        <button type="button" onClick={() => setNonce((value) => value + 1)}>重试</button>
      </div>
    );
  }

  if (view === undefined || ui === undefined) {
    return <p className="dsh-invest-executor-session-page-loading">正在读取执行会话…</p>;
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
      <ExecutorSessionSurface view={surfaceView} ui={ui} onUi={onUi} {...(onBack === undefined ? {} : { onBack })} onDecideApproval={onDecideApproval} onPause={view.status === 'running' || view.status === 'paused' ? () => control(view.status === 'paused' ? 'resume' : 'pause') : undefined} onStop={view.status === 'stopped' || view.status === 'failed' ? undefined : () => control('stop')} onSubmitTicket={onSubmitTicket} busy={busy} now={() => Date.now()} loadBook={loadBook} pickSymbol={pickSymbol} />
    </div>
  );
}
