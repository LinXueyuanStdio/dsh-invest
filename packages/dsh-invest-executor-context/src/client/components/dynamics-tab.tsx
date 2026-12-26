/**
 * 「交易动态」页签的展示面。
 *
 * 把一次交易会话读成一张仪表盘:顶部是状态条,下面是权益构成与持仓。
 * 所有数字来自 `view` 或宿主补的 `stats`;
 * 读不到的字段画 `—`,绝不用 0 冒充。
 *
 * 组件只订阅语言 hub,不订阅会话数据:数据由 session-ui 在每次轮询时作为 props
 * 传进来,这里不轮询、不请求、不写存储。
 * @module dsh-invest-executor-context/client/components/dynamics-tab
 */
import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import { formatNumberText, type ExecutorSessionTabProps } from 'dsh-invest-executor-ui';
import { useMemo, useSyncExternalStore, type ReactElement } from 'react';
import { formatClock, formatCountdown, formatDay, formatMoney, formatSigned } from '../format.ts';
import type { LocaleHub } from '../i18n.ts';
import { buildDynamics, type Tone } from '../model.ts';
import { PortfolioBreakdown } from './portfolio-breakdown.tsx';

/** 页签渲染入参;`hub` 由 apply 闭包注入,不是契约的一部分。 */
export interface DynamicsTabProps extends ExecutorSessionTabProps {
  readonly hub: LocaleHub;
  /** 挂进内置「交易详情」时只画动态卡片,不重复页面头/KPI。 */
  readonly embedded?: boolean;
}

function statusTone(status: ExecutorSessionView['status']): Tone {
  switch (status) {
    case 'running': return 'ok';
    case 'failed': return 'bad';
    default: return 'muted';
  }
}

function pnlTone(value: number | null): Tone {
  if (value === null || value === 0) return 'muted';
  return value > 0 ? 'up' : 'down';
}

function Kpi({ label, value, sub, tone }: {
  readonly label: string;
  readonly value: string;
  readonly sub?: string;
  readonly tone?: Tone;
}): ReactElement {
  return (
    <div className="dsh-invest-executor-context-kpi" data-kpi data-tone={tone ?? 'muted'}>
      <span className="dsh-invest-executor-context-kpi-label">{label}</span>
      <strong className="dsh-invest-executor-context-kpi-value">{value}</strong>
      {sub === undefined ? null : <small className="dsh-invest-executor-context-kpi-sub">{sub}</small>}
    </div>
  );
}

/**
 * 页签本体。
 * @param props - 会话视图、账户筛选、宿主账户汇总与语言 hub。
 * @returns 仪表盘。
 */
export function DynamicsTab(props: DynamicsTabProps): ReactElement {
  const { view, selectedAccountIds, stats, hub } = props;
  // 语言面到达/切换时重画;只用到递增版本号,不把快照对象塞进 React。
  useSyncExternalStore(hub.subscribe, hub.getSnapshot, hub.getSnapshot);
  const t = hub.t;
  const locale = hub.locale();
  const selectedKey = selectedAccountIds.join('\u0000');
  const model = useMemo(
    () => buildDynamics(view, selectedAccountIds, stats),
    // selectedAccountIds 的内容才是依赖;数组引用在轮询里可能稳定,但不必赌。
    [view, stats, selectedKey],
  );
  const tone = statusTone(view.status);
  const clock = view.clock;
  const clockStatus = t(`executor.dynamics.clock.${clock.status}`);
  const schedule = clock.scheduleKind === null ? '' : t(`executor.dynamics.clock.${clock.scheduleKind}`);
  const next = clock.status === 'running' && clock.nextAt !== null
    ? t('executor.dynamics.clock.next', { time: formatClock(clock.nextAt, locale) })
    : t('executor.dynamics.clock.noNext');
  const lastCause = clock.lastCause === null ? undefined : t(`executor.dynamics.clock.last.${clock.lastCause}`);
  const linkTone: Tone = view.link.status === 'broken' ? 'bad' : 'muted';
  const pendingCount = model.totals.openOrders + model.totals.pendingApprovals;
  const { pending, recentFills } = model;
  const accountName = (id: string) => model.accounts.find((row) => row.accountId === id)?.label ?? id;
  const number = (value: string) => formatNumberText(value, locale) || '—';
  const side = (value?: 'buy' | 'sell') => value === undefined ? '' : t(`executor.dynamics.event.side.${value}`);
  return (
    <section
      className={`dsh-invest-executor-context${props.embedded === true ? ' dsh-invest-executor-context-embedded' : ''}`}
      data-executor-dynamics
      data-embedded={props.embedded === true ? true : undefined}
      data-status={view.status}
    >
      {props.embedded === true ? null : (
      <>
      <header className="dsh-invest-executor-context-head">
        <div className="dsh-invest-executor-context-headline">
          <span className="dsh-invest-executor-context-live" data-tone={tone} aria-hidden="true" />
          <h2 className="dsh-invest-executor-context-title">{t('executor.dynamics.tab')}</h2>
          <span className="dsh-invest-executor-context-status" data-tone={tone}>{t(`executor.dynamics.status.${view.status}`)}</span>
        </div>
        <div className="dsh-invest-executor-context-meta">
          <span className="dsh-invest-executor-context-meta-item" data-clock>
            {[clockStatus, schedule, next].filter((part) => part !== '').join(' · ')}
          </span>
          {lastCause === undefined ? null : <span className="dsh-invest-executor-context-meta-item">{lastCause}</span>}
          <span className="dsh-invest-executor-context-meta-item" data-seq>
            {t('executor.dynamics.meta.seq', { seq: view.asOfSeq })}
          </span>
          <span className="dsh-invest-executor-context-meta-item" data-executors>
            <span className="dsh-invest-executor-context-executors" aria-hidden="true">
              {view.executors.map((executor) => (
                <span
                  key={executor.executorId}
                  className="dsh-invest-executor-context-executor"
                  data-health={executor.health}
                  title={`${executor.venue}/${executor.kind} · ${t(`executor.dynamics.health.${executor.health}`)}`}
                />
              ))}
            </span>
            {t('executor.dynamics.account.executors', { count: view.executors.length })}
          </span>
          <span className="dsh-invest-executor-context-meta-item">{t('executor.dynamics.account.list', { count: model.totals.accounts })}</span>
          <span className="dsh-invest-executor-context-meta-item" data-tone={linkTone} data-link={view.link.status}>
            {t(`executor.dynamics.link.${view.link.status}`)}
          </span>
        </div>
      </header>

      <div className="dsh-invest-executor-context-kpis">
        <Kpi
          label={t('executor.dynamics.kpi.equity')}
          value={model.totals.currency === null ? t('executor.dynamics.kpi.mixed') : formatMoney(model.totals.equity, model.totals.currency, locale)}
          sub={t('executor.dynamics.kpi.accounts', { count: model.totals.accounts })}
        />
        <Kpi
          label={t('executor.dynamics.kpi.pnl')}
          value={model.totals.currency === null ? t('executor.dynamics.kpi.mixed') : formatSigned(model.totals.pnl, model.totals.currency, locale)}
          {...(model.totals.dayPnl === null ? {} : { sub: t('executor.dynamics.kpi.day', { value: formatSigned(model.totals.dayPnl, model.totals.currency ?? '', locale) }) })}
          tone={pnlTone(model.totals.pnl)}
        />
        <Kpi
          label={t('executor.dynamics.kpi.positions')}
          value={model.totals.currency === null ? t('executor.dynamics.kpi.mixed') : formatMoney(model.totals.positionsValue, model.totals.currency, locale)}
          sub={t('executor.dynamics.positions.count', { count: model.positions.length })}
        />
        <Kpi
          label={t('executor.dynamics.kpi.pending')}
          value={String(pendingCount)}
          sub={t('executor.dynamics.kpi.pendingHint', { orders: model.totals.openOrders, approvals: model.totals.pendingApprovals })}
          tone={pendingCount > 0 ? 'warn' : 'muted'}
        />
      </div>

      </>
      )}
      {pending.approvals.length + pending.drift === 0 ? null : (
        <section className="dsh-invest-executor-context-attention" data-trade-attention>
          {pending.approvals.map((approval) => (
            <div key={approval.actionId}>
              <b>{t('executor.dynamics.activity.approval')}</b>
              <span>{approval.order || approval.reason || approval.notional}</span>
              <time>{approval.remainingMs === 0 ? t('executor.dynamics.activity.expired') : formatCountdown(approval.remainingMs)}</time>
            </div>
          ))}
          {pending.reconciles.map((drift) => (
            <div key={drift.id}>
              <b>{t('executor.dynamics.event.reconcile.drift')}</b>
              <span>{accountName(drift.accountId)}</span>
              <span>{t('executor.dynamics.activity.fields', { count: drift.fields })}</span>
            </div>
          ))}
        </section>
      )}
      <PortfolioBreakdown key={JSON.stringify([view.executorSessionId, selectedKey])} {...props} model={model} t={t} locale={locale} />
      {pending.orders.length + recentFills.length === 0 ? null : (
        <div className="dsh-invest-executor-context-activity">
          {pending.orders.length === 0 ? null : (
            <section data-trade-orders>
              <h3>{t('executor.dynamics.activity.orders')} <small>{pending.openOrders}</small></h3>
              {pending.orders.slice(0, 4).map((order) => (
                <div key={order.accountId + ':' + order.clientOrderId}>
                  <span>{order.instrument ?? order.clientOrderId}<small>{accountName(order.accountId)}</small></span>
                  <span>{side(order.side)} {number(order.qty)}{order.price === '' ? null : ' × ' + number(order.price)}</span>
                  <span>{t(`executor.dynamics.orderStatus.${order.status}`)}</span>
                </div>
              ))}
              {pending.orders.length > 4 ? <small>{t('executor.dynamics.activity.moreOrders')}</small> : null}
            </section>
          )}
          {recentFills.length === 0 ? null : (
            <section data-trade-fills>
              <h3>{t('executor.dynamics.activity.recent')}</h3>
              {recentFills.map((fill) => (
                <div key={fill.accountId + ':' + fill.fillId}>
                  <span>{fill.instrument?.ticker ?? fill.orderId ?? '—'}<small>{accountName(fill.accountId)}</small></span>
                  <span>{side(fill.side)} {number(fill.qty)} × {number(fill.price)}</span>
                  <time>{fill.time === undefined ? '—' : formatDay(fill.time, locale) + ' ' + formatClock(fill.time, locale)}</time>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
      {props.embedded === true ? (
        <details className="dsh-invest-executor-context-runtime" data-embedded-status>
          <summary>{t('executor.dynamics.activity.session')} · {t(`executor.dynamics.status.${view.status}`)}{clock.status === 'running' ? ' · ' + next : ''}</summary>
          <span>{[clockStatus, schedule, lastCause, t('executor.dynamics.meta.seq', { seq: view.asOfSeq }), t(`executor.dynamics.link.${view.link.status}`)].filter(Boolean).join(' · ')}</span>
        </details>
      ) : null}
    </section>
  );
}
