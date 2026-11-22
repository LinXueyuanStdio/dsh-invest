/**
 * 「待审批 + 审计」对话框:工作区级的 inbox。
 *
 * ## 为什么是对话框,而不是一页
 *
 * 待审批的存储属于某个 Executor Session(文件在那个 Executor Session 的目录里),审计则是各 Executor Session 自己的
 * `audit.jsonl` 加工作区级事件拼起来的一份。但「有哪些等待处理」是跨 Executor Session 的
 * 问题;把它们放进某个 Executor Session 的页面,会让「换个 Executor Session 就看不到另一条待审批」这件事
 * 变成缺陷。所以入口在面包屑末尾(inbox 图标 + 待处理计数),内容在这个对话框里,
 * 与当前停在哪个策略/Executor Session 无关 —— 跨 Executor Session 的聚合由 host 的读取接口完成。
 *
 * Executor Session 自己的时间线不在这里 —— 那是 Executor Session 右侧 panel 的「活动」页签。
 *
 * ## 数据
 *
 * 打开时读三样:工作区状态(判断操作者)、`listApprovals`(只留 pending)、
 * `readAudit`(审计,支持加载更多)。关闭不保留任何状态,下次打开重新读 ——
 * 这是一张「现在有什么要处理」的快照,不是缓存。
 *
 * @module dsh-invest/client/components/activity-dialog
 */

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { X } from 'lucide-react';
import type { Strategy } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { getSessionId, getShell, subscribeSessionId } from '../shell.ts';
import type { PendingApproval, PlaceOrderInput, TradingApi, TradingState } from '../trading-api.ts';
import { messageOf } from '../trading-errors.ts';

/** 对话框入参。 */
export interface ActivityDialogProps {
  readonly t: Translate;
  readonly open: boolean;
  /** 关闭(遮罩、Esc、关闭按钮三条路都走它)。 */
  readonly onClose: () => void;
  /** 审批结果改变后通知页面:徽标与 Executor Session 事实都要跟着刷新。 */
  readonly onChanged?: () => void;
  /** 测试注入;缺省读页面壳里的客户端。 */
  readonly api?: TradingApi;
}

/** 审计一次读多少条;「加载更多」每次加这么多。 */
const AUDIT_PAGE = 100;

/**
 * 审批只能由挂载会话的操作者处理。
 *
 * 不把按钮画成「有但点了报错」:挂到别的会话的 Strategy,这里直接禁用。
 * @param executorSessionId - 审批所属的 Executor Session。
 * @param state - 工作区状态(Executor Session → Strategy → attachedSessionId)。
 * @param sessionId - 本页会话。
 * @returns 是否允许处理。
 */
function isOperator(executorSessionId: string, state: TradingState | undefined, sessionId: string | undefined): boolean {
  const executorSession = state?.executorSessions.find((item) => item.id === executorSessionId);
  if (executorSession === undefined) return true;
  const strategy: Strategy | undefined = state?.strategies.items.find((item) => item.id === executorSession.strategyId);
  return strategy?.attachedSessionId === undefined || strategy.attachedSessionId === sessionId;
}

/**
 * 待审批与审计。
 * @param props - 见 {@link ActivityDialogProps}。
 * @returns 由宿主 `Modal` 承载的对话框;关闭时渲染空。
 */
/**
 * 一条待审批：倒计时自己走 1Hz。
 *
 * 时钟原先在对话框根上，于是只要有一条待审批，最多 100 行审计也会跟着每秒重渲染。
 * 时间只影响这一行的文案与三个按钮，收进这一行之后审计列表在倒计时期间完全不动。
 */
function ApprovalRow(props: {
  readonly approval: PendingApproval;
  readonly t: Translate;
  readonly state: TradingState | undefined;
  readonly sessionId: string | undefined;
  readonly busy: boolean;
  readonly onDecide: (approval: PendingApproval, outcome: 'allowed-once' | 'rejected') => void;
  readonly onDismiss: (approval: PendingApproval) => void;
}): ReactElement {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => { setNow(Date.now()); }, 1_000);
    return () => { clearInterval(timer); };
  }, []);
  const { approval, t } = props;
  const expired = approval.expiresAt <= now;
  const allowed = isOperator(approval.executorSessionId, props.state, props.sessionId) && !expired && !props.busy;
  const seconds = Math.max(0, Math.ceil((approval.expiresAt - now) / 1000));
  return (
    <li className="dsh-invest-activity-row" data-approval={approval.id}>
      <div className="dsh-invest-activity-row-main">
        <span>{approval.summary}</span>
        <span className="dsh-invest-trade-muted">
          {expired ? t('activity.expired') : t('trading.order.expires', { seconds })}
        </span>
      </div>
      <div className="dsh-invest-activity-row-actions">
        <button type="button" disabled={!allowed} data-testid={`approval-${approval.id}-approve`} onClick={() => { props.onDecide(approval, 'allowed-once'); }}>{t('trading.order.approve')}</button>
        <button type="button" disabled={!allowed} data-testid={`approval-${approval.id}-reject`} onClick={() => { props.onDecide(approval, 'rejected'); }}>{t('trading.order.reject')}</button>
        <button type="button" disabled={!allowed} data-testid={`approval-${approval.id}-dismiss`} onClick={() => { props.onDismiss(approval); }}>{t('trading.order.dismiss')}</button>
      </div>
    </li>
  );
}

export function ActivityDialog({ t, open, onClose, onChanged, api }: ActivityDialogProps): ReactElement | null {
  const client = api ?? getShell()?.trading;
  const sessionId = useSyncExternalStore(subscribeSessionId, getSessionId, getSessionId);
  const [state, setState] = useState<TradingState | undefined>(undefined);
  const [approvals, setApprovals] = useState<readonly PendingApproval[]>([]);
  const [audit, setAudit] = useState<Array<Record<string, unknown>>>([]);
  const [auditLimit, setAuditLimit] = useState(AUDIT_PAGE);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  /** 读一遍三份数据;`silent` 用于审批后的重读(不闪「加载中」)。 */
  const load = useCallback(async (silent = false): Promise<void> => {
    if (client === undefined) {
      setError(t('trading.unavailable'));
      return;
    }
    if (!silent) setLoading(true);
    try {
      /*
       * 两项能力都按「可能有」读:旧 host(或测试替身)没有它们时,对话框该显示
       * 「没有待审批 / 没有审计」,而不是整页报错。
       */
      const readApprovals = client.listApprovals;
      const readAudit = client.readAudit;
      const [next, pending, entries] = await Promise.all([
        client.readState(),
        readApprovals === undefined ? Promise.resolve([] as readonly PendingApproval[]) : readApprovals.call(client),
        readAudit === undefined ? Promise.resolve([] as Array<Record<string, unknown>>) : readAudit.call(client, auditLimit),
      ]);
      setState(next);
      // 只留真的等待处理的:已批准/已拒绝的记录属于审计,不占「待处理」。
      setApprovals(pending.filter((entry) => entry.status === 'pending'));
      setAudit(entries);
      setError(undefined);
    } catch (caught) {
      setError(messageOf(caught, t));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [client, t, auditLimit]);

  /*
   * 每次打开都重读(这是「现在有什么要处理」的快照,不沿用上次的结果);
   * 「加载更多」改 limit 也走这一条 —— `load` 的依赖里有它。
   */
  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

  /** 批准/拒绝/关闭一条审批;批准会顺带把订单提交出去(与 Executor Session 页的内联卡同一条路)。 */
  const decide = (approval: PendingApproval, outcome: 'allowed-once' | 'rejected'): void => {
    if (client === undefined) return;
    void (async () => {
      setBusy(true);
      try {
        await client.decideApproval(approval.id, outcome);
        if (outcome === 'allowed-once') {
          const base = { ...approval.order, approvalId: approval.id };
          const order: PlaceOrderInput = approval.order.type === 'market'
            ? { ...base, type: 'market', referencePrice: approval.order.referencePrice ?? 0 }
            : { ...base, type: 'limit', limitPrice: approval.order.limitPrice ?? 0 };
          await client.placeOrder(order);
        }
        await load(true);
        onChanged?.();
      } catch (caught) {
        setError(messageOf(caught, t));
      } finally {
        setBusy(false);
      }
    })();
  };

  /** 撤掉一条审批(不批准、不拒绝,直接从待办里移除)。 */
  const dismiss = (approval: PendingApproval): void => {
    if (client === undefined) return;
    void (async () => {
      setBusy(true);
      try {
        await client.cancelApproval(approval.id);
        await load(true);
        onChanged?.();
      } catch (caught) {
        setError(messageOf(caught, t));
      } finally {
        setBusy(false);
      }
    })();
  };

  const count = approvals.length;

  return (
    <Modal
      open={open}
      headless
      title={t('trading.inbox.title')}
      onClose={onClose}
      className="dsh-invest-activity-dialog"
    >
        <header className="dsh-invest-activity-dialog-head">
          <h2>{t('trading.inbox.title')}</h2>
          <button
            type="button"
            className="dsh-invest-activity-close"
            aria-label={t('trading.inbox.close')}
            title={t('trading.inbox.close')}
            data-testid="activity-dialog-close"
            onClick={onClose}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </header>

        {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
        {/* 读到之前不画「没有待审批」:那是把「还没读到」说成「没有」。 */}
        {loading ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : null}

        {loading ? null : (
          <>
        <section className="dsh-invest-activity-section">
          <h3>
            {t('activity.approvals')}
            <span className="dsh-invest-activity-count" data-empty={count === 0 ? 'true' : undefined}>{count}</span>
          </h3>
          <ul className="dsh-invest-activity-list">
            {approvals.map((approval) => (
              <ApprovalRow
                key={approval.id}
                approval={approval}
                t={t}
                state={state}
                sessionId={sessionId}
                busy={busy}
                onDecide={decide}
                onDismiss={dismiss}
              />
            ))}
            {approvals.length === 0 ? <li className="dsh-invest-trade-muted">{t('activity.noApprovals')}</li> : null}
          </ul>
        </section>

        <section className="dsh-invest-activity-section">
          <h3>{t('activity.audit')}</h3>
          <ul className="dsh-invest-activity-list">
            {audit.map((entry, index) => (
              <li key={index} className="dsh-invest-activity-row">
                <span className="dsh-invest-activity-audit-type">{String(entry['type'] ?? 'event')}</span>
                <span className="dsh-invest-trade-muted">
                  {String(entry['accountId'] ?? entry['state'] ?? entry['latched'] ?? '')}
                </span>
              </li>
            ))}
            {audit.length === 0 ? <li className="dsh-invest-trade-muted">{t('activity.empty')}</li> : null}
          </ul>
          <button type="button" className="dsh-invest-trade-link" data-testid="activity-audit-more" onClick={() => { setAuditLimit((value) => value + AUDIT_PAGE); }}>{t('activity.loadMore')}</button>
        </section>
          </>
        )}
    </Modal>
  );
}
