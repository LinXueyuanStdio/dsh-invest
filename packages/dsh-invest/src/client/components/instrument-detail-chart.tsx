/**
 * 标的详情页中间的 Vela K 线。
 *
 * ## 为什么 Vela 是动态 import
 *
 * 与图表页同一条理由：`client.js` 里已经有 Vela，但**执行**它要等用户真的要看图。
 * 详情页会随自选面板一起挂载，静态 import 会让「只是打开自选」也付一次 Vela 初始化。
 * 所以这里在 effect 里 `await import('@luxalgo/vela')`，第一次真的画图时才执行。
 *
 * ## 离线 bars，不注册 provider
 *
 * 图只有一个标的、一个周期，没必要造一棵 workspace。先用宿主的 `/router/history`
 * （或插件注册的直连 provider）取一段 bars，再以 `data` 建一张静态 Vela 图 ——
 * 没有实时流、没有画线工具栏、没有 workspace 持久化。切标的/切周期时重建，
 * 因为这里的图是一次性的，保留旧实例反而要把 cell/market 状态再对一遍。
 *
 * ## 颜色从外面来
 *
 * Vela 的 up/down 是 canvas 里的字面量，读不到 CSS 变量。自选主表知道用户选的是
 * 中国红涨还是国际绿涨，所以由它把具体色值传下来；核心单独使用时走 Vela 主题默认。
 *
 * @module dsh-invest/client/components/instrument-detail-chart
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { DataProvider, OHLCV, VelaTheme } from '@luxalgo/vela';
import { describeError } from '../../shared/errors.ts';
import { createHostProvider } from '../chart/host-provider.ts';
import { clientChartProviderOf } from '../chart/provider-registry.ts';
import { readDocumentTheme, type VelaThemeName } from '../chart/theme.ts';
import { parseDetailSymbol } from './stock-detail-panel.tsx';

/** 图上一屏的根数；与 Vela 深度的缺省档一致。 */
const DETAIL_BARS = 240;

/** 取 bars 的等待上限：上游挂住时也要落到可重试的说明，不能永远转圈。 */
const BARS_TIMEOUT_MS = 20_000;

/** 一张详情图的小端口；测试用一个只记录参数的替身。 */
export interface DetailChartHandle {
  setTheme(theme: VelaThemeName): void;
  destroy(): void;
}

/** 建图入参。 */
export interface DetailChartOptions {
  readonly symbol: string;
  readonly timeframe: string;
  readonly theme: VelaThemeName;
  readonly data: readonly OHLCV[];
  readonly upColor?: string;
  readonly downColor?: string;
}

/** 详情图组件的 props。 */
export interface InstrumentDetailChartProps {
  /** `venue:ticker`。 */
  readonly symbol: string;
  readonly locale: 'zh' | 'en';
  /** 具体色值（不是 CSS 变量）：Vela 在 canvas 里画。 */
  readonly upColor?: string;
  readonly downColor?: string;
  /** 测试注入口；缺省走宿主真实接口。 */
  readonly loadBars?: (symbol: string, timeframe: string) => Promise<readonly OHLCV[]>;
  /** 测试注入口；缺省动态 import Vela。 */
  readonly createChart?: (
    container: HTMLElement,
    options: DetailChartOptions,
  ) => DetailChartHandle | Promise<DetailChartHandle>;
}

/** 周期。id 是 Vela 周期写法，label 只用于这个条。 */
const PERIODS = [
  { id: '15', zh: '15分', en: '15m' },
  { id: '60', zh: '60分', en: '1h' },
  { id: '240', zh: '4时', en: '4h' },
  { id: 'D', zh: '日K', en: '1D' },
  { id: 'W', zh: '周K', en: '1W' },
] as const;

const DEFAULT_PERIOD = 'D';

function copy(locale: 'zh' | 'en', zh: string, en: string): string {
  return locale === 'en' ? en : zh;
}

/**
 * 一个 venue 一个 provider 实例：详情页每次切标的都重建图，但 provider 的目录/
 * 能力缓存没有必要跟着重建。
 */
const PROVIDERS = new Map<string, DataProvider>();

function providerOf(venue: string): DataProvider {
  const cached = PROVIDERS.get(venue);
  if (cached !== undefined) return cached;
  const direct = clientChartProviderOf(venue)?.create;
  const provider = direct === undefined
    ? createHostProvider(venue, undefined, { router: true })
    : direct() as DataProvider;
  PROVIDERS.set(venue, provider);
  return provider;
}

/**
 * 默认取 bars。`symbol` 是 `venue:ticker`，venue 可能带 `.HOST` 后缀。
 * @param symbol - 标的 id。
 * @param timeframe - Vela 周期。
 * @returns 升序 bars；认不出 venue/ticker 时抛错（由组件落成可重试的说明）。
 */
export async function loadDetailBars(symbol: string, timeframe: string): Promise<readonly OHLCV[]> {
  const { venue, ticker } = parseDetailSymbol(symbol);
  if (venue === '' || ticker === '') throw new Error(`无法解析标的:${symbol}`);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => { reject(new Error('K 线读取超时。')); }, BARS_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      providerOf(venue).getBars(ticker, timeframe, { limit: DETAIL_BARS }),
      timeout,
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * 默认建图：Vela 的静态 K 线。`data` 给了就不走 provider，所以不需要 provider 表。
 * @param container - 画布容器。
 * @param options - 标的/周期/主题/颜色/bars。
 * @returns 只暴露主题切换与销毁的最小句柄。
 */
async function createVelaChart(container: HTMLElement, options: DetailChartOptions): Promise<DetailChartHandle> {
  const { Vela, resolveTheme } = await import('@luxalgo/vela');
  /*
   * 只给 upColor/downColor 选项不够:当前价线、成交量等从 theme 取色。CN 红涨时
   * 这几处会仍按默认的绿涨画。所以把两个色值也盖进自定义主题。
   */
  const themed = (name: VelaThemeName): VelaTheme => ({
    ...resolveTheme(name),
    ...(options.upColor === undefined ? {} : { upColor: options.upColor }),
    ...(options.downColor === undefined ? {} : { downColor: options.downColor }),
  });
  const chart = new Vela(container, {
    symbol: options.symbol,
    timeframe: options.timeframe,
    data: [...options.data],
    theme: themed(options.theme),
    height: '100%',
    live: false,
    priceStyle: 'candles',
    volume: true,
    drawings: false,
    currentPriceLine: true,
    animations: false,
    ...(options.upColor === undefined ? {} : { upColor: options.upColor }),
    ...(options.downColor === undefined ? {} : { downColor: options.downColor }),
  });
  return {
    setTheme(theme) { chart.setTheme(themed(theme)); },
    destroy() { chart.destroy(); },
  };
}

/** 状态。`ready` 之外都在画布上盖一层有文本的说明。 */
type ChartStatus = 'loading' | 'ready' | 'empty' | 'error';

/**
 * 详情页的 K 线块：标题 + 周期条 + 画布。
 * @param props - 见 {@link InstrumentDetailChartProps}。
 * @returns K 线块。
 */
export function InstrumentDetailChart(props: InstrumentDetailChartProps): ReactElement {
  const { symbol, locale } = props;
  const [period, setPeriod] = useState<string>(DEFAULT_PERIOD);
  const [status, setStatus] = useState<ChartStatus>('loading');
  const [message, setMessage] = useState<string | undefined>(undefined);
  const [reload, setReload] = useState(0);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<DetailChartHandle | undefined>(undefined);

  useEffect(() => {
    const container = hostRef.current;
    if (container === null) return undefined;
    let disposed = false;
    chartRef.current?.destroy();
    chartRef.current = undefined;
    container.replaceChildren();
    setStatus('loading');
    setMessage(undefined);
    const load = props.loadBars ?? loadDetailBars;
    const create = props.createChart ?? createVelaChart;
    void (async () => {
      try {
        const bars = await load(symbol, period);
        if (disposed) return;
        if (bars.length === 0) {
          setStatus('empty');
          setMessage(copy(locale, '这个标的还没有 K 线。', 'No candles for this instrument yet.'));
          return;
        }
        const chart = await create(container, {
          symbol,
          timeframe: period,
          theme: readDocumentTheme(),
          data: bars,
          ...(props.upColor === undefined ? {} : { upColor: props.upColor }),
          ...(props.downColor === undefined ? {} : { downColor: props.downColor }),
        });
        if (disposed) {
          chart.destroy();
          return;
        }
        chartRef.current = chart;
        setStatus('ready');
      } catch (error) {
        if (disposed) return;
        setStatus('error');
        setMessage(describeError(error));
      }
    })();
    return () => {
      disposed = true;
      chartRef.current?.destroy();
      chartRef.current = undefined;
      container.replaceChildren();
    };
    // 颜色变化也要重建:canvas 里的涨跌色不是 CSS 变量。
  }, [symbol, period, locale, props.upColor, props.downColor, props.loadBars, props.createChart, reload]);

  // 宿主明暗切换:图不重建,只换主题(指标/缩放都不受影响)。
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return undefined;
    const observer = new MutationObserver(() => {
      chartRef.current?.setTheme(readDocumentTheme());
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] });
    return () => { observer.disconnect(); };
  }, []);

  return (
    <div className="dsh-invest-instrument-chart-block" data-testid="instrument-detail-chart-block">
      <div className="dsh-invest-instrument-chart-head">
        <span className="dsh-invest-instrument-chart-title">{copy(locale, 'K 线', 'Candles')}</span>
        <div
          className="dsh-invest-instrument-periods"
          role="group"
          aria-label={copy(locale, 'K 线周期', 'Candle interval')}
        >
          {PERIODS.map((one) => (
            <button
              key={one.id}
              type="button"
              className="dsh-invest-instrument-period"
              data-testid={`instrument-detail-period-${one.id}`}
              aria-pressed={one.id === period ? 'true' : 'false'}
              onClick={() => { setPeriod(one.id); }}
            >
              {locale === 'en' ? one.en : one.zh}
            </button>
          ))}
        </div>
      </div>
      <div className="dsh-invest-instrument-chart-stage">
        <div
          ref={hostRef}
          className="dsh-invest-instrument-chart-host"
          data-testid="instrument-detail-chart"
          data-period={period}
          data-status={status}
        />
        {status === 'ready' ? null : (
          <div
            className={`dsh-invest-instrument-chart-state is-${status}`}
            role={status === 'error' ? 'alert' : 'status'}
            data-testid={`instrument-detail-chart-${status}`}
          >
            <span>
              {status === 'loading'
                ? copy(locale, '正在读取 K 线…', 'Loading candles…')
                : message ?? ''}
            </span>
            {status === 'error' ? (
              <button
                type="button"
                className="dsh-invest-instrument-chart-retry"
                data-testid="instrument-detail-chart-retry"
                onClick={() => { setReload((value) => value + 1); }}
              >
                {copy(locale, '重试', 'Retry')}
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
