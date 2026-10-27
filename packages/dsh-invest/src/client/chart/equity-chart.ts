/**
 * Run 页的账户市值曲线 —— 一个**只画线**的 Vela 实例。
 *
 * 这里不复用 `vela-controller.ts`(K 线工作区):它要符号解析、行情 provider、
 * 指标与画线,而权益序列是 host 已经算好的离线点。用 `Vela` 的 offline `data`
 * 模式,网络请求为零,窗口缩放/十字光标仍然由 Vela 自己提供。
 *
 * 归一到 OHLCV:Vela 的离线入口只收 K 线形状。权益曲线没有开高低收,四个价格
 * 都填同一个权益值,再把 `priceStyle` 设成 `area`,视觉上就是一条面积线。
 *
 * @module dsh-invest/client/chart/equity-chart
 */

import type { EquityPoint } from '../../shared/trading/index.ts';
import { formatMoney } from '../trading-format.ts';
import { readDocumentTheme, type VelaThemeName } from './theme.ts';

/** Vela 离线入口接受的一根 bar(时间 `time` 是 epoch 毫秒)。 */
export interface EquityBar {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

/** 挂载参数。 */
export interface EquityChartOptions {
  readonly points: readonly EquityPoint[];
  /** 缺省读宿主明暗主题。 */
  readonly theme?: VelaThemeName;
}

/** 一个已挂载的曲线。 */
export interface EquityChartHandle {
  /** 用新点替换曲线数据:不销毁实例,缩放/十字光标留在原处。 */
  setPoints(points: readonly EquityPoint[]): Promise<void>;
  destroy(): void;
}

/**
 * 把权益点折成 Vela 的 bar。
 *
 * 时间必须**严格递增**:同一毫秒的两个采样点会让 Vela 的索引假定失效;这里给
 * 重复时间加 1ms(排序后),不丢点。非有限数的点直接跳过 —— 曲线不该画出 NaN。
 * @param points - host 返回的权益点。
 * @returns 升序的 bar;少于两个有效点时为 `[]`(一条线至少要有两端)。
 */
export function equityBarsOf(points: readonly EquityPoint[]): EquityBar[] {
  const bars: EquityBar[] = [];
  let last = Number.NEGATIVE_INFINITY;
  for (const point of [...points].sort((left, right) => left.at - right.at)) {
    if (!Number.isFinite(point.at) || !Number.isFinite(point.equity)) continue;
    const time = point.at <= last ? last + 1 : point.at;
    last = time;
    bars.push({ time, open: point.equity, high: point.equity, low: point.equity, close: point.equity });
  }
  return bars.length < 2 ? [] : bars;
}

/**
 * 在容器里挂一张 Vela 权益曲线。
 *
 * 动态 import:只有 Run 页真的画出曲线时才加载 Vela;空的/加载中的状态不付这
 * 份代价。Vela 构造失败(WebGL/Canvas 不可用)由调用方的 error boundary 接住。
 * @param container - 已布局的容器。
 * @param options - 权益点与主题。
 * @returns 卸载时调用 `destroy()` 的句柄。
 */
export async function mountEquityChart(
  container: HTMLElement,
  options: EquityChartOptions,
): Promise<EquityChartHandle> {
  const data = equityBarsOf(options.points);
  if (data.length < 2) {
    return {
      async setPoints() { /* 还画不出一条线;等调用方补到两个点 */ },
      destroy() { /* 没有图可拆 */ },
    };
  }
  const { Vela } = await import('@luxalgo/vela');
  const chart = new Vela(container, {
    data,
    priceStyle: 'area',
    theme: options.theme ?? readDocumentTheme(),
    // 权益曲线不是可交易标的:关掉成交量、画线工具栏与实时尾巴。
    volume: false,
    drawings: false,
    live: false,
    currentPriceLine: true,
    animations: false,
    height: '100%',
    /*
     * 右轴是金额,不是价格。Vela 默认的 tick 已经算好了位置,这里只改标签,
     * 让「$10,240.00」与 KPI 行的 `formatMoney` 完全一致。
     */
    priceAxis: {
      ticks: (context) => context.defaults.map((tick) => ({ ...tick, label: formatMoney(tick.price) })),
    },
  });
  try {
    await chart.ready();
  } catch (error) {
    chart.destroy();
    throw error;
  }
  return {
    async setPoints(points) {
      const next = equityBarsOf(points);
      // 少于两个点时保留上一帧:曲线突然消失比停在上一帧更像「坏了」。
      if (next.length < 2) return;
      await chart.setMarket({ data: next });
    },
    destroy: () => { chart.destroy(); },
  };
}
