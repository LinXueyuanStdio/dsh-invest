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
import { Activity, Settings2 } from 'lucide-react';
import type { DataProvider, NativeIndicatorInfo, OHLCV, VelaTheme } from '@luxalgo/vela';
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
  /** 打开 Vela 自带的图表设置对话框（Canvas / Scales and lines / …）。 */
  openSettings?(): void;
  /** Vela 已注册的原生指标目录。 */
  availableIndicators?(): Promise<readonly NativeIndicatorInfo[]>;
  /** 往图上加一个原生指标（SMA / EMA / BOLL / RSI / MACD …）。 */
  addIndicator?(type: string): void;
}

/** 建图入参。 */
export interface DetailChartOptions {
  readonly symbol: string;
  readonly timeframe: string;
  readonly theme: VelaThemeName;
  readonly data: readonly OHLCV[];
  readonly upColor?: string;
  readonly downColor?: string;
  /** 触屏/整页落点:设置对话框走 Vela 的 mobile 呈现(全屏)。 */
  readonly mobile?: boolean;
}

/** 详情图组件的 props。 */
export interface InstrumentDetailChartProps {
  /** `venue:ticker`。 */
  readonly symbol: string;
  readonly locale: 'zh' | 'en';
  /** 具体色值（不是 CSS 变量）：Vela 在 canvas 里画。 */
  readonly upColor?: string;
  readonly downColor?: string;
  /** 触屏/整页落点:设置对话框走 Vela 的 mobile 呈现(全屏)。 */
  readonly mobile?: boolean;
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
  { id: '60', zh: '1小时', en: '1h' },
  { id: '240', zh: '4小时', en: '4h' },
  { id: 'D', zh: '日线', en: '1D' },
  { id: 'W', zh: '周线', en: '1W' },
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
  /*
   * 设置对话框默认挂在 280px 高的画布里会被裁掉;body 又拿不到 Vela 的 --vela-*
   * 主题变量(会变成透明浮层)。所以造一个 fixed 的宿主挂到 body,把图根的 Vela
   * 变量复制过去 —— 既避开 container-type 的包含块,也不丢主题。
   * dialogHost 是 renderer 的公开配置项,workspace 内部也走它。
   */
  let dialogHost: HTMLElement | undefined;
  try {
    const source = container.firstElementChild;
    if (source instanceof HTMLElement && typeof document !== 'undefined') {
      dialogHost = document.createElement('div');
      dialogHost.className = 'dsh-invest-instrument-dialog-host';
      document.body.appendChild(dialogHost);
      const sourceStyle = getComputedStyle(source);
      for (const name of Array.from(sourceStyle)) {
        if (name.startsWith('--vela-')) dialogHost.style.setProperty(name, sourceStyle.getPropertyValue(name));
      }
      chart.renderer.set('dialogHost', dialogHost);
    }
  } catch { /* 旧渲染器没有这一项:设置仍会开在画布里 */ }
  try {
    chart.renderer.setLayoutMode(options.mobile === true ? 'mobile' : 'desktop');
  } catch { /* 旧渲染器没有这一项 */ }
  // 默认带一条 MA20:既是行情图最常见的那条线,也证明指标确实在跑。
  try { chart.addNativeIndicator('moving-average'); } catch { /* 指标不可用时只画 K 线 */ }
  return {
    setTheme(theme) { chart.setTheme(themed(theme)); },
    destroy() {
      chart.destroy();
      dialogHost?.remove();
    },
    openSettings() { chart.renderer.openSettings(); },
    availableIndicators() { return chart.availableNativeIndicators(); },
    addIndicator(type) { chart.addNativeIndicator(type); },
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
  const actionsRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const [indicatorItems, setIndicatorItems] = useState<readonly NativeIndicatorInfo[]>([]);
  const [indicatorsBusy, setIndicatorsBusy] = useState(false);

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
          ...(props.mobile === undefined ? {} : { mobile: props.mobile }),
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

  // 换标的/周期会重建图,旧图的指标目录不再代表这张图。
  useEffect(() => {
    setIndicatorsOpen(false);
    setIndicatorItems([]);
  }, [symbol, period]);

  // 打开指标菜单时向 Vela 要一次目录(它知道当前图支持哪些指标)。
  useEffect(() => {
    if (!indicatorsOpen) return undefined;
    const handle = chartRef.current;
    const load = handle?.availableIndicators;
    if (load === undefined) {
      setIndicatorItems([]);
      return undefined;
    }
    let alive = true;
    setIndicatorsBusy(true);
    void load.call(handle).then((items) => {
      if (!alive) return;
      setIndicatorItems(items.filter((item) => item.supported));
    }).catch(() => {
      if (alive) setIndicatorItems([]);
    }).finally(() => {
      if (alive) setIndicatorsBusy(false);
    });
    return () => { alive = false; };
  }, [indicatorsOpen]);

  // 点外面/Esc 关闭指标菜单。
  useEffect(() => {
    if (!indicatorsOpen || typeof document === 'undefined') return undefined;
    const onPointer = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target) === true) return;
      if (actionsRef.current?.contains(target) === true) return;
      setIndicatorsOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setIndicatorsOpen(false);
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [indicatorsOpen]);

  return (
    <div className="dsh-invest-instrument-chart-block" data-testid="instrument-detail-chart-block">
      <div className="dsh-invest-instrument-chart-head">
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
        <div className="dsh-invest-instrument-chart-actions" ref={actionsRef}>
          <button
            type="button"
            className="dsh-invest-instrument-chart-action"
            data-testid="instrument-detail-indicators"
            aria-label={copy(locale, '指标', 'Indicators')}
            title={copy(locale, '指标', 'Indicators')}
            aria-haspopup="menu"
            aria-expanded={indicatorsOpen ? 'true' : 'false'}
            disabled={status !== 'ready'}
            onClick={() => { setIndicatorsOpen((open) => !open); }}
          >
            <Activity size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="dsh-invest-instrument-chart-action"
            data-testid="instrument-detail-settings"
            aria-label={copy(locale, '图表设置', 'Chart settings')}
            title={copy(locale, '图表设置', 'Chart settings')}
            disabled={status !== 'ready'}
            onClick={() => {
              setIndicatorsOpen(false);
              chartRef.current?.openSettings?.();
            }}
          >
            <Settings2 size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        {indicatorsOpen ? (
          <div
            className="dsh-invest-instrument-indicator-menu"
            data-testid="instrument-detail-indicator-menu"
            role="menu"
            ref={menuRef}
            aria-label={copy(locale, '技术指标', 'Technical indicators')}
          >
            {indicatorsBusy ? (
              <div className="dsh-invest-instrument-indicator-empty" role="status">
                {copy(locale, '正在读取指标…', 'Loading indicators…')}
              </div>
            ) : indicatorItems.length === 0 ? (
              <div className="dsh-invest-instrument-indicator-empty" role="status">
                {copy(locale, '没有可用指标。', 'No indicators available.')}
              </div>
            ) : indicatorItems.map((item) => (
              <button
                key={item.type}
                type="button"
                className="dsh-invest-instrument-indicator-item"
                data-testid={`instrument-detail-indicator-${item.type}`}
                role="menuitem"
                onClick={() => {
                  chartRef.current?.addIndicator?.(item.type);
                  setIndicatorsOpen(false);
                }}
              >
                <span>{item.title}</span>
                <span className="dsh-invest-instrument-indicator-state">
                  {item.present ? copy(locale, '已加', 'On') : ''}
                  {item.beta === true ? ` ${copy(locale, '测试', 'beta')}` : ''}
                </span>
              </button>
            ))}
          </div>
        ) : null}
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
