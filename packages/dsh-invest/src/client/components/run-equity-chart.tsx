/**
 * Run 页的账户市值曲线卡。
 *
 * 数据由 host 采样(`GET /runs/:id/equity`),组件只负责「把这个序列交给 Vela」。
 * 不拿成交重算权益:入金/出金、资金费率与手续费都会让成交重放和真实权益对不上。
 *
 * 曲线实例**不随每次轮询重建**:点变了走 `setMarket({ data })`,用户拖过的缩放
 * 与十字光标留在原处;只有从「不够两个点」变成「够画线」时才新建。
 *
 * @module dsh-invest/client/components/run-equity-chart
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { EquityPoint } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import type { EquityChartHandle } from '../chart/equity-chart.ts';
import { formatMoney, formatPct, formatSignedMoney, pnlTone } from '../trading-format.ts';

/** 卡片入参。 */
export interface RunEquityChartProps {
  readonly t: Translate;
  readonly points: readonly EquityPoint[];
  /** 宿主没有这条路由(旧版本)。 */
  readonly unsupported?: boolean;
  readonly loading?: boolean;
  readonly error?: string;
  /** 读取失败时的重试入口;缺省不画按钮。 */
  readonly onRetry?: () => void;
}

/**
 * 账户市值曲线。
 * @param props - 见 {@link RunEquityChartProps}。
 * @returns 一张卡片;数据不足/不可用时画可断言的说明。
 */
export function RunEquityChart({ t, points, unsupported, loading, error, onRetry }: RunEquityChartProps): ReactElement {
  const canvas = useRef<HTMLDivElement | null>(null);
  const chart = useRef<EquityChartHandle | undefined>(undefined);
  const [mountError, setMountError] = useState<string | undefined>(undefined);
  const drawable = points.length >= 2;
  /*
   * 只有这一种组合会真的画 canvas。错误/不可用/首次加载时 canvas 不在树里,
   * 挂载 effect 必须跟着它一起拆,否则 chart 实例会挂在一个已经卸载的 div 上,
   * 错误恢复后也不会重新挂。
   */
  const visible = drawable && unsupported !== true && error === undefined && !(loading === true && points.length === 0);
  const first = points[0];
  const latest = points[points.length - 1];
  const delta = first === undefined || latest === undefined ? undefined : latest.equity - first.equity;
  const deltaPct = first === undefined || first.equity === 0 || delta === undefined ? undefined : (delta / first.equity) * 100;

  /* 够画线时挂一次;从不够变够才新建,轮询不会拆掉用户的缩放。 */
  useEffect(() => {
    if (!visible) {
      chart.current?.destroy();
      chart.current = undefined;
      return undefined;
    }
    const element = canvas.current;
    if (element === null) return undefined;
    let disposed = false;
    setMountError(undefined);
    void import('../chart/equity-chart.ts').then(async (module) => {
      if (disposed) return;
      try {
        const handle = await module.mountEquityChart(element, { points });
        if (disposed) { handle.destroy(); return; }
        chart.current = handle;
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

  /* 新采样点到达:原地换数据,不重建实例。 */
  useEffect(() => {
    if (chart.current === undefined) return;
    void chart.current.setPoints(points).catch((caught: unknown) => {
      setMountError(caught instanceof Error ? caught.message : String(caught));
    });
  }, [points]);

  return (
    <section className="dsh-invest-run-card dsh-invest-run-equity" data-testid="run-equity">
      <div className="dsh-invest-card-head dsh-invest-run-card-head">
        <h3>{t('trading.run.equity.title')}</h3>
        {latest === undefined ? null : (
          <span className="dsh-invest-run-equity-latest">{formatMoney(latest.equity)}</span>
        )}
        {delta === undefined ? null : (
          <span className="dsh-invest-run-equity-delta" data-tone={pnlTone(delta)}>
            {formatSignedMoney(delta)}
            <small>{formatPct(deltaPct)}</small>
          </span>
        )}
      </div>
      {unsupported === true ? (
        <p className="dsh-invest-trade-muted">{t('trading.run.equity.unavailable')}</p>
      ) : error !== undefined ? (
        <div className="dsh-invest-run-files-error">
          <p className="dsh-invest-trade-muted" role="alert">{t('trading.run.equity.error', { message: error })}</p>
          {onRetry === undefined ? null : <button type="button" data-testid="run-equity-retry" onClick={onRetry}>{t('trading.files.retry')}</button>}
        </div>
      ) : loading === true && points.length === 0 ? (
        <p className="dsh-invest-trade-muted" role="status">{t('trading.run.equity.loading')}</p>
      ) : !drawable ? (
        <p className="dsh-invest-trade-muted">{t('trading.run.equity.empty')}</p>
      ) : (
        <>
          {mountError === undefined ? null : (
            <p className="dsh-invest-trade-muted" role="alert">{t('trading.run.equity.mountError', { message: mountError })}</p>
          )}
          {visible ? <div ref={canvas} className="dsh-invest-run-equity-canvas" data-testid="run-equity-canvas" /> : null}
        </>
      )}
    </section>
  );
}
