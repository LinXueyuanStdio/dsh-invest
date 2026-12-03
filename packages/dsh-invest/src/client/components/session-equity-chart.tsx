/**
 * Executor Session 页的账户市值曲线卡。
 *
 * 数据由 host 采样(`GET /executor-sessions/:id/equity`),组件只负责「把这个序列交给 Vela」。
 * 不拿成交重算权益:入金/出金、资金费率与手续费都会让成交重放和真实权益对不上。
 *
 * 曲线实例**不随每次轮询重建**:点变了走 `setMarket({ data })`,用户拖过的缩放
 * 与十字光标留在原处;只有从「不够两个点」变成「够画线」时才新建。
 *
 * @module dsh-invest/client/components/session-equity-chart
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Maximize2 } from 'lucide-react';
import type { EquityPoint } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import type { EquityChartHandle, EquityGuide } from '../chart/equity-chart.ts';
import { formatMoney, formatPct, formatSignedMoney, pnlTone } from '../trading-format.ts';

/** Agent 下拉的一行。 */
export interface EquityAgentOption {
  readonly sessionId: string;
  readonly title?: string;
}

/** 账户下拉的一行。 */
export interface EquityAccountOption {
  readonly accountId: string;
  readonly label: string;
}

/** 卡片入参。 */
export interface ExecutorSessionEquityChartProps {
  readonly t: Translate;
  readonly points: readonly EquityPoint[];
  /** 连接的 agent session；有它才画 agent 下拉。 */
  readonly agents?: readonly EquityAgentOption[];
  /** 选中的 agent；省略 = 全部。 */
  readonly agent?: string;
  onAgentChange?(sessionId: string): void;
  /** 会话里的账户；有它才画账户下拉。 */
  readonly accounts?: readonly EquityAccountOption[];
  /** 选中的账户；省略 = 全部。 */
  readonly account?: string;
  onAccountChange?(accountId: string): void;
  readonly loading?: boolean;
  /** 正在从历史文件回填更早的点;只影响标题行的状态,不挡已画出的曲线。 */
  readonly backfilling?: boolean;
  /** 更早的历史还没取完;图表拖到最左缘时求下一页。 */
  readonly hasOlder?: boolean;
  readonly onLoadOlder?: () => void;
  readonly error?: string;
  /** 读取失败时的重试入口;缺省不画按钮。 */
  readonly onRetry?: () => void;
  /**
   * 初始资金:图上画一条横线,回答「现在相对起点赚了还是亏了」。
   * 缺失时整条参考线不画,不拿 0 或 10_000 冒充。
   */
  readonly startingEquity?: number;
  /** 已付手续费;回本线 = 初始资金 + 手续费。缺省只画初始资金线。 */
  readonly fees?: number;
}

/**
 * 账户市值曲线。
 * @param props - 见 {@link ExecutorSessionEquityChartProps}。
 * @returns 一张卡片;数据不足/不可用时画可断言的说明。
 */
export function ExecutorSessionEquityChart({ t, points, agents, agent, onAgentChange, accounts, account, onAccountChange, loading, backfilling, hasOlder, onLoadOlder, error, onRetry, startingEquity, fees }: ExecutorSessionEquityChartProps): ReactElement {
  const canvas = useRef<HTMLDivElement | null>(null);
  const chart = useRef<EquityChartHandle | undefined>(undefined);
  const [mountError, setMountError] = useState<string | undefined>(undefined);
  const guidesRef = useRef<readonly EquityGuide[]>([]);
  /** Vela 的界面语言:曲线不重建,只把新标签推给 setLocale。 */
  const locale = t.locale ?? 'en';
  const localeRef = useRef(locale);
  localeRef.current = locale;
  /* 拖到最左缘的回调在图表挂载时就要有；用 ref 保持最新，不重建实例。 */
  const loadOlderRef = useRef(onLoadOlder);
  loadOlderRef.current = onLoadOlder;
  const hasOlderRef = useRef(hasOlder);
  hasOlderRef.current = hasOlder;
  const drawable = points.length >= 2;
  /*
   * 只有这一种组合会真的画 canvas。错误/不可用/首次加载时 canvas 不在树里,
   * 挂载 effect 必须跟着它一起拆,否则 chart 实例会挂在一个已经卸载的 div 上,
   * 错误恢复后也不会重新挂。
   */
  const visible = drawable && error === undefined && !(loading === true && points.length === 0);
  const first = points[0];
  const latest = points[points.length - 1];
  const delta = first === undefined || latest === undefined ? undefined : latest.equity - first.equity;
  const deltaPct = first === undefined || first.equity === 0 || delta === undefined ? undefined : (delta / first.equity) * 100;
  /*
   * 参考价线。回本线必须**含手续费**:已付的手续费也是成本,权益要盖过它才算
   * 真的回本。手续费读不到(undefined)时只画初始资金线,不把回本线画成起点线。
   */
  const guides: EquityGuide[] = (() => {
    if (startingEquity === undefined || !Number.isFinite(startingEquity)) return [];
    const items: EquityGuide[] = [{
      price: startingEquity,
      label: t('trading.session.equity.startingLine', { value: formatMoney(startingEquity) }),
      color: '#8b949e',
    }];
    if (fees !== undefined && Number.isFinite(fees) && fees > 0) {
      items.push({
        price: startingEquity + fees,
        label: t('trading.session.equity.breakEven', { value: formatMoney(startingEquity + fees) }),
        color: '#2da44e',
      });
    }
    return items;
  })();
  const guideKey = guides.map((guide) => `${guide.price}:${guide.label}`).join('|');
  guidesRef.current = guides;
  const guideKeyRef = useRef(guideKey);
  guideKeyRef.current = guideKey;

  /* 够画线时挂一次;从不够变够才新建,轮询不会拆掉用户的缩放。 */
  useEffect(() => {
    if (!visible) {
      chart.current?.destroy();
      chart.current = undefined;
      return undefined;
    }
    const element = canvas.current;
    if (element === null) return undefined;
    const initialGuideKey = guideKey;
    let disposed = false;
    setMountError(undefined);
    void import('../chart/equity-chart.ts').then(async (module) => {
      if (disposed) return;
      try {
        const handle = await module.mountEquityChart(element, {
          points,
          guides,
          locale: localeRef.current,
          onReachStart: () => { if (hasOlderRef.current === true) loadOlderRef.current?.(); },
        });
        if (disposed) { handle.destroy(); return; }
        chart.current = handle;
        // import 期间可能已经切过语言;后赋值的 locale 要补推一次。
        handle.setLocale?.(localeRef.current);
        // import 是异步的:等待期间 props 可能已经变了,只有变了才补一次。
        if (guideKeyRef.current !== initialGuideKey) handle.setGuides(guidesRef.current);
      } catch (caught) {
        if (!disposed) setMountError(caught instanceof Error ? caught.message : String(caught));
      }
    });
    return () => {
      disposed = true;
      chart.current?.destroy();
      chart.current = undefined;
    };
    // points 只在第一次挂载时用;后续变化走下面的 setPoints。
  }, [visible]);

  /* 语言切换:Vela 的十字光标读数/时间轴跟着换,曲线本身不动。 */
  useEffect(() => {
    chart.current?.setLocale?.(locale);
  }, [locale]);

  /* 新采样点到达:原地换数据,不重建实例。 */
  useEffect(() => {
    if (chart.current === undefined) return;
    void chart.current.setPoints(points).catch((caught: unknown) => {
      setMountError(caught instanceof Error ? caught.message : String(caught));
    });
  }, [points]);

  /*
   * 参考线随初始资金/手续费变化。依赖用两端拼出来的字符串,而不是每次渲染都
   * 新建的 `guides` 数组 —— 那会让每一次轮询都重画两条线。
   */
  useEffect(() => {
    chart.current?.setGuides(guides);
  }, [guideKey]);

  /** 一键把视口拉回全部采样点;渲染器不支持时只留下一条可读的错误,不抛到页面上。 */
  const fitToAll = (): void => {
    try {
      chart.current?.fitToAll();
    } catch (caught) {
      setMountError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  return (
    <section className="dsh-invest-session-card dsh-invest-session-equity" data-testid="session-equity">
      <div className="dsh-invest-card-head dsh-invest-session-card-head">
        <h3>{t('trading.session.equity.title')}</h3>
        {latest === undefined ? null : (
          <span className="dsh-invest-session-equity-latest">{formatMoney(latest.equity)}</span>
        )}
        {delta === undefined ? null : (
          <span className="dsh-invest-session-equity-delta" data-tone={pnlTone(delta)}>
            {formatSignedMoney(delta)}
            <small>{formatPct(deltaPct)}</small>
          </span>
        )}
        {backfilling === true ? (
          <span className="dsh-invest-session-equity-backfill" role="status">{t('trading.session.equity.backfilling')}</span>
        ) : null}
        <button
          type="button"
          className="dsh-invest-session-equity-fit"
          data-testid="session-equity-fit"
          title={t('trading.session.equity.fit')}
          aria-label={t('trading.session.equity.fit')}
          onClick={fitToAll}
        >
          <Maximize2 size={16} aria-hidden="true" />
        </button>
      </div>
      {agents === undefined && accounts === undefined ? null : (
        <div className="dsh-invest-session-equity-filters" data-testid="session-equity-filters">
          {agents === undefined ? null : (
            <label className="dsh-invest-session-equity-filter">
              <span>{t('trading.session.equity.agent')}</span>
              <select
                data-equity-agent
                value={agent ?? ''}
                onChange={(event) => { onAgentChange?.(event.target.value); }}
              >
                <option value="">{t('trading.session.equity.allAgents')}</option>
                {agents.map((row) => (
                  <option key={row.sessionId} value={row.sessionId}>{row.title ?? row.sessionId}</option>
                ))}
              </select>
            </label>
          )}
          {accounts === undefined ? null : (
            <label className="dsh-invest-session-equity-filter">
              <span>{t('trading.session.equity.account')}</span>
              <select
                data-equity-account
                value={account ?? ''}
                onChange={(event) => { onAccountChange?.(event.target.value); }}
              >
                <option value="">{t('trading.session.equity.allAccounts')}</option>
                {accounts.map((row) => (
                  <option key={row.accountId} value={row.accountId}>{row.label}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {guides.length === 0 ? null : (
        <div className="dsh-invest-session-equity-guides" data-testid="session-equity-guides">
          {guides.map((guide) => (
            <span key={guide.label} className="dsh-invest-session-equity-guide">
              <span className="dsh-invest-session-equity-guide-dot" style={{ background: guide.color }} aria-hidden="true" />
              {guide.label}
            </span>
          ))}
        </div>
      )}
      {error !== undefined ? (
        <div className="dsh-invest-session-files-error">
          <p className="dsh-invest-trade-muted" role="alert">{t('trading.session.equity.error', { message: error })}</p>
          {onRetry === undefined ? null : <button type="button" data-testid="session-equity-retry" onClick={onRetry}>{t('trading.files.retry')}</button>}
        </div>
      ) : loading === true && points.length === 0 ? (
        <p className="dsh-invest-trade-muted" role="status">{t('trading.session.equity.loading')}</p>
      ) : !drawable ? (
        <p className="dsh-invest-trade-muted">{t('trading.session.equity.empty')}</p>
      ) : (
        <>
          {mountError === undefined ? null : (
            <p className="dsh-invest-trade-muted" role="alert">{t('trading.session.equity.mountError', { message: mountError })}</p>
          )}
          {visible ? <div ref={canvas} className="dsh-invest-session-equity-canvas" data-testid="session-equity-canvas" /> : null}
        </>
      )}
    </section>
  );
}
