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

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Activity, Settings2 } from 'lucide-react';
import type { DataProvider, NativeIndicatorInfo, OHLCV, VelaTheme } from '@luxalgo/vela';
import { describeError } from '../../shared/errors.ts';
import { createHostProvider } from '../chart/host-provider.ts';
import { venueTimeframesOf } from '../chart/venue-timeframes.ts';
import { sharedMarketStream } from '../chart/market-stream.ts';
import { marketIdentityOfKey } from '../chart/venue-market.ts';
import { clientChartProviderOf } from '../chart/provider-registry.ts';
import { readDocumentTheme, type VelaThemeName } from '../chart/theme.ts';
import { ensureVelaLocales, velaLocaleOf } from '../chart/vela-locale.ts';
import type { ContractSpec, MarketFamily } from '../../shared/invest/identity.ts';
import { timeframeOfVela } from '../../shared/invest/timeframe.ts';
import { parseDetailSymbol } from './stock-detail-panel.tsx';

/** 图上一屏的根数；与 Vela 深度的缺省档一致。 */
const DETAIL_BARS = 240;

/** 取 bars 的等待上限：上游挂住时也要落到可重试的说明，不能永远转圈。 */
const BARS_TIMEOUT_MS = 20_000;

/** 一张详情图的小端口；测试用一个只记录参数的替身。 */
export interface DetailChartHandle {
  setTheme(theme: VelaThemeName): void;
  /** 跟随宿主切换 Vela 界面语言;不重建图。 */
  setLocale?(locale: 'zh' | 'en'): void;
  destroy(): void;
  /** 同一个图切市场（不销毁实例，指标/设置都保留）。 */
  setMarket?(symbol: string, timeframe: string): Promise<void>;
  /** 涨跌色变化:直接改渲染配置,不重建图。 */
  setColors?(upColor?: string, downColor?: string): void;
  /** 手机整页与宽分栏的 Vela 呈现切换。 */
  setLayoutMode?(mobile: boolean): void;
  /** 读取失败后在原图上重试。 */
  retry?(): Promise<void>;
  /** 容器尺寸变化后重排(分裂条拖动、窄栏/整页切换)。 */
  resize?(): void;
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
  /** 界面语言;缺省英文。Vela 的菜单/设置/指标目录按它翻译。 */
  readonly locale?: 'zh' | 'en';
  readonly upColor?: string;
  readonly downColor?: string;
  /** 触屏/整页落点:设置对话框走 Vela 的 mobile 呈现(全屏)。 */
  readonly mobile?: boolean;
  /** 数据面的状态回调（加载/就绪/空/失败）。 */
  readonly onStatus?: (status: 'loading' | 'ready' | 'empty' | 'error', message?: string) => void;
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
  /**
   * 该标的所属 venue 支持的周期(Vela 写法);缺省按 `/sources` 的 venue 投影读。
   * 只用于过滤周期条:过滤后为空时保留全部档位(fail open)。
   */
  readonly supportedTimeframes?: readonly string[];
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

/** ticker 里的市场键前缀（`linear-usdt:BTCUSDT`）→ 推送订阅要的 family/contract。 */
function marketOfTicker(ticker: string): { ticker: string; family?: MarketFamily; contract?: ContractSpec } {
  const at = ticker.indexOf(':');
  if (at <= 0) return { ticker };
  const identity = marketIdentityOfKey(ticker.slice(0, at));
  return { ticker: ticker.slice(at + 1), ...(identity ?? {}) };
}

/**
 * 一张详情图自己的 DataProvider。
 *
 * `getBars` 走宿主（或插件直连）的历史接口；`subscribe` **复用页面唯一的**
 * `sharedMarketStream`（Router 那条 WebSocket），所以切标的只是换订阅，不会新开
 * 连接，也不会重建图表。推送失败不影响已经读到的 bars。
 * @param venue - 数据源 id。
 * @param onStatus - 数据面状态回调。
 * @returns 交给 Vela feed 的 provider。
 */
function chartProviderOf(
  venue: string,
  onStatus?: (status: 'loading' | 'ready' | 'empty' | 'error', message?: string) => void,
): DataProvider {
  return {
    info: () => ({
      name: venue,
      capabilities: { enumerate: false, stream: true, symbolInfo: false },
    }),
    async getBars(ticker, timeframe) {
      onStatus?.('loading');
      try {
        const bars = await loadDetailBars(`${venue}:${ticker}`, timeframe);
        if (bars.length === 0) {
          onStatus?.('empty');
          return [];
        }
        return [...bars];
      } catch (error) {
        onStatus?.('error', describeError(error));
        throw error;
      }
    },
    subscribe(ticker, timeframe, onBar) {
      const market = marketOfTicker(ticker);
      // Hub 的 stream caps 用契约层周期（1d/60m），Vela 的 D/60 要先换算。
      const resolution = timeframeOfVela(timeframe) ?? timeframe;
      return sharedMarketStream().subscribe({
        venue,
        ticker: market.ticker,
        timeframe: resolution,
        ...(market.family === undefined ? {} : { family: market.family }),
        ...(market.contract === undefined ? {} : { contract: market.contract }),
      }, onBar, () => {
        // 实时推送失败时保留已有 bars;下一次重连会重新订阅。
      });
    },
  };
}

/**
 * 默认建图：Vela K 线 + 数据 Provider + 共享行情流。
 *
 * 实例只建一次；切标的/周期走 `chart.setMarket`，指标、设置、缩放都保留，也不会
 * 重建 canvas —— 这是「切换不卡顿」的关键。
 * @param container - 画布容器。
 * @param options - 标的/周期/主题/颜色/状态回调。
 * @returns 图句柄。
 */
async function createVelaChart(container: HTMLElement, options: DetailChartOptions): Promise<DetailChartHandle> {
  ensureVelaLocales();
  const { Vela, resolveTheme, MultiProviderFeed } = await import('@luxalgo/vela');
  let currentUp = options.upColor;
  let currentDown = options.downColor;
  /*
   * 只给 upColor/downColor 选项不够:当前价线、成交量等从 theme 取色。CN 红涨时
   * 这几处会仍按默认的绿涨画。所以把两个色值也盖进自定义主题。
   */
  const themed = (name: VelaThemeName): VelaTheme => ({
    ...resolveTheme(name),
    ...(currentUp === undefined ? {} : { upColor: currentUp }),
    ...(currentDown === undefined ? {} : { downColor: currentDown }),
  });
  let terminal: 'empty' | 'error' | undefined;
  const report = (status: 'loading' | 'ready' | 'empty' | 'error', message?: string): void => {
    if (status === 'empty' || status === 'error') terminal = status;
    options.onStatus?.(status, message);
  };
  const feed = new MultiProviderFeed();
  const registrations = new Map<string, Promise<void>>();
  const ensureProvider = async (symbol: string): Promise<void> => {
    const { venue } = parseDetailSymbol(symbol);
    if (venue === '') throw new Error(`无法解析标的:${symbol}`);
    let pending = registrations.get(venue);
    if (pending === undefined) {
      pending = feed.registerProvider(venue, chartProviderOf(venue, report));
      registrations.set(venue, pending);
    }
    await pending;
  };
  await ensureProvider(options.symbol);
  const chart = new Vela(container, {
    symbol: options.symbol,
    timeframe: options.timeframe,
    theme: themed(options.theme),
    locale: velaLocaleOf(options.locale ?? 'en'),
    height: '100%',
    live: true,
    priceStyle: 'candles',
    volume: true,
    drawings: false,
    currentPriceLine: true,
    animations: false,
    ...(currentUp === undefined ? {} : { upColor: currentUp }),
    ...(currentDown === undefined ? {} : { downColor: currentDown }),
  }, { dataFeed: feed });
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
  /** 把图根上的 Vela 主题变量同步到设置对话框的宿主(主题切换后要用一次)。 */
  const syncDialogTokens = (): void => {
    if (dialogHost === undefined) return;
    const source = container.firstElementChild;
    if (!(source instanceof HTMLElement)) return;
    const style = getComputedStyle(source);
    for (const name of Array.from(style)) {
      if (name.startsWith('--vela-')) dialogHost.style.setProperty(name, style.getPropertyValue(name));
    }
  };
  /**
   * 把主题底色写进 Vela 的 `layout.background`(设置里 Canvas → Background 那一项)。
   *
   * 只靠 `setTheme` 时,图根/轴槽与画布配置的底色可能不同步:深色主题下
   * 画布是深色、右轴/底部还是浅色,或者反过来。`applyConfig` 是 Vela 文档
   * 里的 partial patch,把两边钉成同一个颜色;右轴、底部时间轴都属于这张图,
   * 自然一起铺满。
   */
  const applyThemeBackground = (theme: VelaTheme): void => {
    try {
      chart.renderer.applyConfig({ layout: { background: theme.background } });
    } catch { /* 旧渲染器没有富配置 */ }
  };
  try {
    chart.renderer.setLayoutMode(options.mobile === true ? 'mobile' : 'desktop');
  } catch { /* 旧渲染器没有这一项 */ }
  const initialTheme = themed(options.theme);
  applyThemeBackground(initialTheme);
  /*
   * 默认的 canvas margins 是 10% 上下 + 10 根右侧空白。详情卡只有 280–360px 高,
   * 这些留白会变成右轴/底部一圈「不是 K 线网格」的白边:最新一根离右轴很远,
   * 最低价下方还有一条空带。缩到 0,让网格一直铺到轴和底部。
   * 这是 Vela 的 ChartConfig.margins(设置里的 Canvas → Margins),不是 CSS。
   */
  try {
    chart.renderer.applyConfig({ margins: { top: 0, bottom: 0, right: 0 } });
    chart.renderer.set('gridlines', true);
  } catch { /* 旧渲染器没有富配置 */ }
  // 默认带一条 MA20:既是行情图最常见的那条线,也证明指标确实在跑。
  try { chart.addNativeIndicator('moving-average'); } catch { /* 指标不可用时只画 K 线 */ }
  // 首屏：等 Vela 真的画完再撤掉 loading；provider 报的 empty/error 优先。
  void chart.ready().then(() => {
    if (terminal === undefined) report('ready');
  }).catch(() => { /* provider 已经把失败原因报给组件 */ });
  return {
    setTheme(theme) {
      const next = themed(theme);
      chart.setTheme(next);
      applyThemeBackground(next);
      syncDialogTokens();
    },
    destroy() {
      chart.destroy();
      feed.destroy();
      dialogHost?.remove();
    },
    async setMarket(symbol, timeframe) {
      terminal = undefined;
      await ensureProvider(symbol);
      await chart.setMarket({ symbol, timeframe });
      if (terminal === undefined) report('ready');
    },
    setColors(up, down) {
      currentUp = up;
      currentDown = down;
      chart.renderer.set({
        ...(up === undefined ? {} : { upColor: up }),
        ...(down === undefined ? {} : { downColor: down }),
      });
      const next = themed(readDocumentTheme());
      chart.setTheme(next);
      applyThemeBackground(next);
      syncDialogTokens();
    },
    setLayoutMode(mobile) {
      chart.renderer.setLayoutMode(mobile ? 'mobile' : 'desktop');
    },
    setLocale(locale) {
      chart.setLocale(velaLocaleOf(locale));
    },
    resize() { chart.resize(); },
    async retry() {
      const market = chart.market;
      terminal = undefined;
      await chart.setMarket({ data: [] });
      if (market.symbol === undefined || market.timeframe === undefined) return;
      await chart.setMarket({ symbol: market.symbol, timeframe: market.timeframe });
      if (terminal === undefined) report('ready');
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
  const [fetchedTimeframes, setFetchedTimeframes] = useState<readonly string[] | undefined>(undefined);
  const [status, setStatus] = useState<ChartStatus>('loading');
  const [message, setMessage] = useState<string | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | undefined>(undefined);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<DetailChartHandle | undefined>(undefined);
  const actionsRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const [indicatorItems, setIndicatorItems] = useState<readonly NativeIndicatorInfo[]>([]);
  const [indicatorsBusy, setIndicatorsBusy] = useState(false);
  const mountedRef = useRef(true);
  const creatingRef = useRef(false);
  const localeRef = useRef(locale);
  localeRef.current = locale;
  /*
   * 周期条按 venue 支持的周期过滤:通用档位里总有源没有的(腾讯 A 股没有 4h),
   * 留在界面上就是一次可预见的 not-covered。过滤后为空(旧宿主/没有元数据)时
   * 保留全部档位 —— 宁可多给一个按钮,也不能因为读不到元数据把图变成没周期可选。
   */
  const periods = props.supportedTimeframes ?? fetchedTimeframes;
  const availablePeriods = periods === undefined || periods.length === 0
    ? PERIODS
    : PERIODS.filter((one) => periods.includes(one.id));
  const visiblePeriods = availablePeriods.length > 0 ? availablePeriods : PERIODS;
  const effectivePeriod = visiblePeriods.some((one) => one.id === period)
    ? period
    : (visiblePeriods.find((one) => one.id === DEFAULT_PERIOD)?.id ?? visiblePeriods[0]!.id);

  const marketRef = useRef({ symbol, period: effectivePeriod });
  marketRef.current = { symbol, period: effectivePeriod };

  // 未注入时按 `/sources` 的 venue 投影读一次该源支持的周期;读不到就保留全档位。
  useEffect(() => {
    if (props.supportedTimeframes !== undefined) return undefined;
    let cancelled = false;
    const { venue } = parseDetailSymbol(symbol);
    void venueTimeframesOf(venue, locale).then((list) => {
      if (!cancelled) setFetchedTimeframes(list);
    }).catch(() => { /* 读不到就保留全档位 */ });
    return () => { cancelled = true; };
  }, [symbol, locale, props.supportedTimeframes]);

  // 卸载只销毁一次:切标的/周期不销毁图,否则指标、设置、缩放都会丢。
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      chartRef.current?.destroy();
      chartRef.current = undefined;
    };
  }, []);

  /**
   * 数据面状态。首次加载盖整张画布;切市场时保留旧图,只在角落提示失败。
   */
  const onStatus = useCallback((next: 'loading' | 'ready' | 'empty' | 'error', nextMessage?: string): void => {
    if (!mountedRef.current) return;
    if (next === 'loading') {
      if (chartRef.current === undefined) setStatus('loading');
      else setSwitching(true);
      return;
    }
    if (next === 'ready') {
      setStatus('ready');
      setMessage(undefined);
      setSwitching(false);
      setSwitchError(undefined);
      return;
    }
    if (next === 'empty') {
      setStatus('empty');
      setMessage(nextMessage ?? copy(localeRef.current, '这个标的还没有 K 线。', 'No candles for this instrument yet.'));
      setSwitching(false);
      return;
    }
    setSwitching(false);
    if (chartRef.current === undefined) {
      setStatus('error');
      setMessage(nextMessage ?? copy(localeRef.current, 'K 线读取失败。', 'Could not load candles.'));
    } else {
      setSwitchError(nextMessage ?? copy(localeRef.current, 'K 线读取失败。', 'Could not load candles.'));
    }
  }, []);

  useEffect(() => {
    const container = hostRef.current;
    if (container === null) return;
    const target = marketRef.current;
    if (chartRef.current !== undefined) {
      // 复用同一个 Vela 实例:setMarket 换市场,指标/设置/缩放都保留。
      setSwitching(true);
      setSwitchError(undefined);
      void chartRef.current.setMarket?.(target.symbol, target.period).catch((error: unknown) => {
        if (!mountedRef.current) return;
        setSwitching(false);
        setSwitchError(describeError(error));
      });
      return;
    }
    if (creatingRef.current) return;
    creatingRef.current = true;
    setStatus('loading');
    setMessage(undefined);
    setSwitchError(undefined);
    const initial = target;
    const create = props.createChart ?? createVelaChart;
    void (async () => {
      try {
        const chart = await create(container, {
          symbol: initial.symbol,
          timeframe: initial.period,
          theme: readDocumentTheme(),
          locale: localeRef.current,
          ...(props.upColor === undefined ? {} : { upColor: props.upColor }),
          ...(props.downColor === undefined ? {} : { downColor: props.downColor }),
          mobile: props.mobile === true,
          onStatus,
        });
        if (!mountedRef.current) {
          chart.destroy();
          return;
        }
        chartRef.current = chart;
        // 创建期间用户已经切了标的/周期:再追一次市场。
        if (marketRef.current.symbol !== initial.symbol || marketRef.current.period !== initial.period) {
          await chart.setMarket?.(marketRef.current.symbol, marketRef.current.period);
        }
      } catch (error) {
        if (!mountedRef.current) return;
        setStatus('error');
        setMessage(describeError(error));
      } finally {
        creatingRef.current = false;
      }
    })();
  }, [symbol, effectivePeriod, attempt, onStatus, props.createChart]);

  // 颜色变化只改渲染配置,不重建图。
  useEffect(() => {
    chartRef.current?.setColors?.(props.upColor, props.downColor);
  }, [props.upColor, props.downColor]);

  useEffect(() => {
    chartRef.current?.setLocale?.(locale);
  }, [locale]);

  useEffect(() => {
    chartRef.current?.setLayoutMode?.(props.mobile === true);
  }, [props.mobile]);

  /*
   * 分栏拖动/详情页从窄栏切整页时,容器宽高会变,而窗口本身没 resize。
   * Vela 的 canvas 必须重新量一次,否则右轴/底部会停在旧尺寸:右边多出一条
   * 宿主底色、底部缺一块图。`chart.resize()` 是 Vela 文档里的入口。
   */
  useEffect(() => {
    const container = hostRef.current;
    if (container === null || typeof ResizeObserver === 'undefined') return undefined;
    let frame: number | undefined;
    const observer = new ResizeObserver(() => {
      if (typeof requestAnimationFrame !== 'function') {
        chartRef.current?.resize?.();
        return;
      }
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = undefined;
        chartRef.current?.resize?.();
      });
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, []);

  /** 失败时的重试:有图就在原图重试,没图就重跑一次创建。 */
  const retry = (): void => {
    if (chartRef.current?.retry !== undefined) {
      setSwitching(true);
      setSwitchError(undefined);
      void chartRef.current.retry().catch((error: unknown) => {
        if (!mountedRef.current) return;
        setSwitching(false);
        setSwitchError(describeError(error));
      });
      return;
    }
    setAttempt((value) => value + 1);
  };

  // 宿主明暗切换:图不重建,只换主题(指标/缩放都不受影响)。
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return undefined;
    const observer = new MutationObserver(() => {
      chartRef.current?.setTheme(readDocumentTheme());
    });
    const options = { attributes: true, attributeFilter: ['data-ds-dark-theme', 'data-theme', 'class'] };
    observer.observe(document.body, options);
    observer.observe(document.documentElement, options);
    // 宿主偏好 system 时,系统明暗变化可能先改底色、晚补属性;两边都听。
    const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : undefined;
    const onSystemTheme = (): void => { chartRef.current?.setTheme(readDocumentTheme()); };
    media?.addEventListener?.('change', onSystemTheme);
    return () => {
      observer.disconnect();
      media?.removeEventListener?.('change', onSystemTheme);
    };
  }, []);

  // 换标的/周期会重建图,旧图的指标目录不再代表这张图。
  useEffect(() => {
    setIndicatorsOpen(false);
    setIndicatorItems([]);
  }, [symbol, effectivePeriod]);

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
    // 语言变了,目录里的名字也要按新语言重取;菜单关着时下次打开自然会取。
  }, [indicatorsOpen, locale]);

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
          {visiblePeriods.map((one) => (
            <button
              key={one.id}
              type="button"
              className="dsh-invest-instrument-period"
              data-testid={`instrument-detail-period-${one.id}`}
              aria-pressed={one.id === effectivePeriod ? 'true' : 'false'}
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
          data-period={effectivePeriod}
          data-status={status}
          data-switching={switching ? 'true' : undefined}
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
                onClick={retry}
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
