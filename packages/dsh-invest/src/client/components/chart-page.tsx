/**
 * 图表页:两阶段渲染 —— **先画框架,再等数据**。
 *
 * ## 为什么框架不等文档
 *
 * 文档要过一次 HTTP(读盘 + 校验 + 版本)。如果整页等它,打开过程的第一秒是一块
 * 空白 —— 用户无法判断"在加载"还是"坏了"。所以页面同步画出框架、状态行与画布容器,
 * 状态行自己说"加载中";文档到了才把市场、画线、指标交给控制器。
 *
 * ## 失败面
 *
 * 文档读失败**不**是错误页:用内置默认文档继续画,状态行标"文档损坏,已用默认值"。
 * 一个坏文件不该让用户看不到图 —— 他要的是一张能用的图,而且此时最好的动作是
 * 让他在图上继续工作,而不是面对一个重试按钮。
 *
 * ## 为什么 Vela 是动态 import
 *
 * `ChartPage` 在 `apply` 时就进了模块图,而 Vela 是整包(~2MB)的图表库。顶层
 * import 会让**每次**插件激活都执行它,包括用户永远不打开图表的会话(以及
 * `scripts/verify.mjs` 那个只有替身 window 的产物验证环境)。所以端口工厂在
 * effect 里 `await import`:只有真的要画图时 Vela 才进入执行。
 *
 * @module dsh-invest/client/components/chart-page
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { ChevronDown, FolderOpen, LayoutGrid, Settings as SettingsIcon, Wallet } from 'lucide-react';
import { BUILD_STAMP, PLUGIN_VERSION } from '../../shared/about.ts';
import type { InvestSettings } from '../../shared/settings.ts';
import type { PluginSourceInfo } from '../../shared/sources.ts';
import { viewIsUsable } from '../../shared/timeframe.ts';
import {
  configureVelaExtensions,
  configureVelaReplay,
  currentVelaExtensionsBridge,
  OPEN_LAYOUT_EVENT,
  OPEN_TRADING_SETTINGS_EVENT,
  type DshInvestExtensions,
} from '../chart/extensions.ts';
import { DEFAULT_SETTINGS, DIRECT_PREFIX, providerSymbol } from '../../shared/settings.ts';
import type { ScriptingEngine } from '@luxalgo/vela';
import { DEFAULT_CHART_DOCUMENT, type ChartDocument, type Study } from '../../shared/document.ts';
import { describeError } from '../../shared/errors.ts';
import { registerChartActions } from '../chart/actions.ts';
import { STRATEGY_TAB_ID } from '../constants.ts';
import type { ChartController, ChartStatus, WorkspaceInfo } from '../chart/controller.ts';
import { createDrawingSync, type DrawingSync } from '../chart/drawings.ts';
import { registerHostTimeframes } from '../chart/host-provider.ts';
import { fallbackTranslate, type Translate } from '../i18n.ts';
import type { LocaleId } from '../../shared/locale.ts';
import type { SettingsApi } from '../settings-api.ts';
import { getSessionId, getShell, type ReadResult } from '../shell.ts';
import { pageInvest } from '../invest/page-link.ts';
import { PreferencesDialog } from './preferences-dialog.tsx';
import { ChartTradingPanel } from './chart-trading-panel.tsx';
import { LayoutDialog } from './layout-dialog.tsx';
import { WorkspaceMenu, type SavedWorkspace } from './workspace-menu.tsx';

/** 页面入参。语言面由 tab 根传下来;单独挂载时可以不给(走默认语言字典)。 */
export interface ChartPageProps {
  /**
   * 要画哪张图。不给时走过渡期的 `/chart`（= 当前那张图）；
   * 标签页宿主永远给。
   */
  readonly slug?: string;
  /** 界面装饰词的翻译函数。 */
  readonly t?: Translate;
  /** DSH 当前语言;Vela 贡献面(自选/订单/日记)用它,不读 navigator。 */
  readonly locale?: LocaleId;
  /**
   * 页面准备好后交出一个 flush（画线同步 + workspace 写入队列）；卸载时以
   * undefined 收回。标签页宿主用它保证「切 tab 之前先把这一张落盘」。
   */
  readonly registerFlush?: (flush: (() => Promise<void>) | undefined) => void;
}

/** 能当普通对象用吗。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 从 chart.json 里取 dshInvest 扩展。 */
function dshExtensionsOf(document: ChartDocument): DshInvestExtensions {
  return (recordOf(recordOf(document.extensions)?.['dshInvest']) ?? {}) as DshInvestExtensions;
}



/** 页面自己记住的文档摘要(只留渲染需要的字段,不把整份文档塞进 state)。 */
interface PageDocument {
  readonly symbol: string;
  readonly timeframe: string;
  /** Vela priceStyle(candles/line/...);旧文档没有时用默认。 */
  readonly priceStyle?: string;
  readonly source: ReadResult['source'];
  /** 读失败(不是"读到了一份默认文档")。 */
  readonly degraded: boolean;
}

/** 文档还没回来时的替身:框架已经画出去了,徽标先用默认市场。 */
const INITIAL_DOCUMENT: PageDocument = {
  symbol: DEFAULT_CHART_DOCUMENT.symbol,
  timeframe: DEFAULT_CHART_DOCUMENT.timeframe,
  source: 'file',
  degraded: false,
};

/** 宿主标的的后缀。文档里的 `BINANCE.HOST:BTCUSDT` 表示"数据来自本地文件"。 */
/** 标的的 provider 段(`BINANCE.HOST:BTCUSDT` → `BINANCE.HOST`)。 */
function providerOf(symbol: string): string {
  const at = symbol.indexOf(':');
  return at < 0 ? symbol : symbol.slice(0, at);
}

/** 标的的 ticker 段。 */
function tickerOf(symbol: string): string {
  const at = symbol.indexOf(':');
  return at < 0 ? '' : symbol.slice(at + 1);
}

/**
 * 卸载时等画线落盘的上限。
 *
 * `flush()` 是一次真实的 POST:磁盘慢/网络挂住时它可能永远不 resolve,而卸载路径
 * 里还排着 `stop()` 与 `destroy()` —— 不能为了最多 1 秒的编辑把整棵 Vela 留在
 * 内存里(它的 ResizeObserver/事件订阅会一直活着)。
 */
const FLUSH_TIMEOUT_MS = 1000;

/**
 * 标的里的 provider id(`BINANCE.HOST:BTCUSDT` → `binance`)。
 *
 * 与 {@link hostVenueOf} 的区别:直连标的(`BINANCE:BTCUSDT`)也要给出一个 id ——
 * 设置还没读到时,工具栏的「切换」得知道该用哪个宿主源。
 * @param symbol - 文档里的标的。
 * @returns 小写 provider id。
 */
function providerIdOf(symbol: string): string {
  const provider = providerOf(symbol).toUpperCase();
  if (provider === '') return DEFAULT_SETTINGS.activeProvider;
  if (provider.endsWith('.HOST')) {
    const host = provider.slice(0, provider.length - '.HOST'.length);
    return host === '' ? DEFAULT_SETTINGS.activeProvider : host.toLowerCase();
  }
  // 没有 .HOST 的是浏览器直连;activeProvider 用 direct: 前缀与同名宿主源区分。
  return provider === '' ? DEFAULT_SETTINGS.activeProvider : `${DIRECT_PREFIX}${provider.toLowerCase()}`;
}

/**
 * 换数据源时把当前 ticker 折成目标源能认的写法。
 *
 * 同一枚币在不同源的符号不同(Binance `BTCUSDT`、Coinbase `BTC-USD`、
 * Hyperliquid `BTC`)。直接把 `BTC` 带进 `BINANCE.HOST` 会得到一个不存在的
 * 标的,表现是「设为当前后图没变」。
 * @param providerId - 设置里的 activeProvider(host 或 direct: 前缀)。
 * @param current - 当前 ticker。
 * @returns 目标源的 ticker。
 */
export function tickerForProvider(providerId: string, current: string): string {
  const ticker = current.trim().toUpperCase();
  if (ticker === '') return ticker;
  const base = ticker
    .replace(/-USD$/, '')
    .replace(/USDT$/, '')
    .replace(/-USDC$/, '');
  const id = providerId.replace(/^direct:/, '').toLowerCase();
  // 永续与现货的 ticker 写法相同(都是 `BTCUSDT`),只是端点不同。
  if (id === 'binance' || id === 'binancefutures') return `${base}USDT`;
  if (id === 'coinbase') return `${base}-USD`;
  if (id === 'hyperliquid') return base;
  return current;
}

/**
 * 设置里**启用**的数据源 id,加上 `/sources` 里的插件 venue —— 要注册进 Vela 的
 * 就是这一组。
 *
 * 插件 venue 不在设置文件里(它们没有启停开关,装了就有),所以只能从 sources 读。
 * 设置还没到时插件 id 仍要返回:文档可能先指向 `TENCENT.HOST`,provider 越晚登记,
 * 那一格就多挂起一会儿。
 * @param settings - 已读到的设置;未读到时只有插件 venue。
 * @param pluginVenueIds - `/sources` 里带 venue 的源 id。
 * @returns provider id 列表。
 */
function providerIdsOf(
  settings: InvestSettings | undefined,
  pluginVenueIds: readonly string[] = [],
): string[] {
  if (settings === undefined) return [...pluginVenueIds];
  return [
    ...settings.builtins.filter((provider) => provider.enabled).map((provider) => provider.id),
    ...settings.custom.filter((provider) => provider.enabled).map((provider) => provider.id),
    ...pluginVenueIds,
  ];
}

/**
 * 这个 provider 是否在设置里(内置/自定义/直连)。
 *
 * 插件 venue 故意不在这里:它没有设置项,`activeProvider` 的规整也不认它。
 * 文档同步回设置时跳过它,才不会在下一次保存里被规整成 `binance`。
 * @param settings - 已读到的设置。
 * @param provider - `providerIdOf` 的结果(可能带 `direct:` 前缀)。
 * @returns 设置里有这个源时为 true。
 */
function isKnownProvider(settings: InvestSettings, provider: string): boolean {
  if (provider.startsWith(DIRECT_PREFIX)) {
    const id = provider.slice(DIRECT_PREFIX.length);
    return settings.direct.some((one) => one.id === id);
  }
  return settings.builtins.some((one) => one.id === provider)
    || settings.custom.some((one) => one.id === provider);
}

/**
 * 从 `/sources` 取插件 venue 的 id。
 * @param sources - 插件数据源元数据。
 * @returns 带 venue 的源 id(去重)。
 */
function pluginVenueIdsOf(sources: readonly PluginSourceInfo[]): string[] {
  return [...new Set(sources.flatMap((source) => (source.venue === undefined ? [] : [source.venue.id])))];
}

/**
 * 第一行左侧的当前数据源文案。
 *
 * 设置读到之前按文档里的标的回答(而不是假装 `BINANCE.HOST`):一个直连的文档
 * 说成宿主源,会让「为什么没走缓存」变成一个无解的问题。
 * @param settings - 已读到的设置(可能还没到)。
 * @param symbol - 文档里的标的。
 * @returns provider 的展示名。
 */
function providerHintOf(settings: InvestSettings | undefined, symbol: string): string {
  // 第一行是**当前图**的数据源,不是设置里「上次保存的当前源」。两者在刚打开
  // 一份已有文档时可能不同(文档是 HYPERLIQUID.HOST,设置还是出厂 BINANCE);
  // 把图说成 BINANCE 会让「为什么没有 asOf」变成一个无解的问题。
  const provider = providerOf(symbol).toUpperCase();
  if (provider !== '') return provider;
  return (settings?.activeProvider ?? DEFAULT_SETTINGS.activeProvider).toUpperCase() + '.HOST';
}

/**
 * 把注册表里带 Vela 适配器的引擎收成工厂表。
 *
 * 只收有 `velaEngine` 的那些:一个纯批处理引擎(只有 `run`)塞进 `engines` 会让
 * 图表在加指标时拿到一个形状不符的对象,而失败点会离原因很远。
 * @param engines - 客户端引擎注册表。
 * @returns 语言 → Vela 引擎工厂。
 */
function engineFactories(engines: {
  list(): readonly { readonly language: string }[];
  get(language: string): { velaEngine?(): unknown } | undefined;
}): Record<string, () => ScriptingEngine> {
  const factories: Record<string, () => ScriptingEngine> = {};
  for (const info of engines.list()) {
    // list() 就是从同一张表投影出来的,所以 get 一定命中(命中不了说明注册表坏了)。
    const engine = engines.get(info.language)!;
    if (engine.velaEngine !== undefined) {
      const factory = engine.velaEngine.bind(engine);
      factories[info.language] = () => factory() as ScriptingEngine;
    }
  }
  return factories;
}

/** 文档来源的说明;正常读到文件时不加噪音。 */
function documentNote(document: PageDocument, t: Translate): string | undefined {
  if (document.degraded) return t('chart.document.degraded');
  if (document.source === 'backup') return t('chart.document.backup');
  if (document.source === 'default') return t('chart.document.default');
  return undefined;
}

/**
 * 图表页。
 * @param props - 见 {@link ChartPageProps}。
 * @returns 框架 + 状态行 + 画布容器。
 */
export function ChartPage(props: ChartPageProps): ReactElement {
  const { t = fallbackTranslate, locale: pageLocale } = props;
  const [status, setStatus] = useState<ChartStatus>({ kind: 'loading' });
  const [documentState, setDocumentState] = useState<PageDocument>(INITIAL_DOCUMENT);
  /**
   * 文档真的读过(成功或降级到默认)之后才允许把它的 provider 同步进设置。
   * `INITIAL_DOCUMENT` 是直连的 `BINANCE:BTCUSDT`,只是占位符。
   */
  const [documentReady, setDocumentReady] = useState(false);
  /** 数据源设置;未读到(加载中/失败)时 undefined —— 界面 fail open 到文档里的标的。 */
  const localeRef = useRef(pageLocale);
  localeRef.current = pageLocale;
  const [settings, setSettings] = useState<InvestSettings | undefined>(undefined);
  /** 设置读取失败的原因;对话框据此画一行可重试的说明。 */
  const [settingsError, setSettingsError] = useState<string | undefined>(undefined);
  /** 每次 +1 触发一次重新读取(对话框的重试入口)。 */
  const [settingsReload, setSettingsReload] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'general' | 'trading'>('general');
  const [layoutOpen, setLayoutOpen] = useState(false);
  const layoutOpenRef = useRef(false);
  const [layoutPosition, setLayoutPosition] = useState<{ left: number; top: number } | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement>(null);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [savedWorkspaces, setSavedWorkspaces] = useState<Array<SavedWorkspace & { state: unknown }>>([]);
  const [workspaceInfo, setWorkspaceInfo] = useState<WorkspaceInfo>({
    id: '1', label: '1', rows: 1, cols: 1, cells: 1, sync: {},
  });
  /** 一次性的告警文本(画线没保存、内容没恢复);比文档来源更该被看见。 */
  const [notice, setNotice] = useState<string | undefined>(undefined);
  /**
   * 工具栏换市场最终没保存。
   *
   * 与 `notice` 分开、也不用 `onStatus` 的 ready 清理:换市场会触发一次重载,
   * 而那条 ready 几乎一定在提交失败之后到 —— 用一次性告警就等于让它自己消失。
   * 只有下一次**成功**的保存才清掉它。
   */
  const [marketFailed, setMarketFailed] = useState(false);
  /** 初始化失败的**翻译后**明细;技术原因留在 `status.message` 里,不直接上屏。 */
  const [detail, setDetail] = useState<string | undefined>(undefined);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<ChartController | undefined>(undefined);
  /** true 之后 Vela 的 workspace 文档是唯一写入者,root 字段不再重复提交。 */
  const workspaceReadyRef = useRef(false);
  /** 平移/缩放与外观配置都是高频事件:合并成一次写盘。 */
  const viewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const configTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /**
   * 页面**当前**的市场身份。`setDocumentState` 是异步的,而 `market:changed` 可能在
   * 同一帧里连续到达 —— 用它比较"这次事件是不是真的换了市场",而不是拿 state 闭包。
   */
  const documentStateRef = useRef<PageDocument>(INITIAL_DOCUMENT);
  /**
   * 最近一次读到的设置。控制器在 effect 里创建,而设置可能比它晚到(两条独立的
   * 请求),所以创建时读 ref 而不是 state 闭包;晚到的设置再补注册 provider。
   */
  const settingsRef = useRef<InvestSettings | undefined>(undefined);
  /**
   * `/sources` 里带 venue 的插件源 id。
   *
   * 它们不在设置文件里,所以单独记一份:文档先到、控制器后建、设置再晚到,这三个
   * 时机都要能拿到同一份列表。
   */
  const pluginVenueIdsRef = useRef<readonly string[]>([]);
  /** 设置客户端:读到设置之后保存/检查更新都走它(壳被销毁也不影响已拿到的实例)。 */
  const settingsApiRef = useRef<SettingsApi | undefined>(undefined);

  /*
   * 自选表点击 → 工作台 activeInstrument → 本页切图。只在自选侧写,图表回写
   * 文档不会反过来再触发一次;`venue:ticker` 在这里换成宿主的 `.HOST` 写法。
   */
  useEffect(() => {
    const invest = pageInvest();
    if (invest === undefined) return undefined;
    const sessionId = getSessionId();
    const scope = sessionId === undefined
      ? { kind: 'workspace' as const, workspaceId: null, sessionId: null }
      : { kind: 'session' as const, workspaceId: null, sessionId };
    const sync = (): void => {
      const active = invest.getSnapshot(scope).activeInstrumentId;
      if (active === null) return;
      const [venue = '', ticker = ''] = String(active).split(':');
      if (ticker === '') return;
      const symbol = `${venue.toUpperCase()}.HOST:${ticker.toUpperCase()}`;
      const controller = controllerRef.current;
      if (controller === undefined || controller.getState().symbol === symbol) return;
      /* v8 ignore next -- 图表尚未 ready 的防御分支;下一条 ready 会重新同步。 */
      void controller.setSymbol(symbol).catch(() => {});
    };
    const off = invest.subscribe(sync);
    sync();
    return off;
  }, [status.kind]);

  /*
   * 让设置里的「当前数据源」跟着图走,而不是反过来。
   *
   * 用户打开一份 `HYPERLIQUID.HOST` 的文档、只改代理就保存时,如果 active 还是
   * 出厂的 `binance`,保存会把图切到 BINANCE.HOST —— 一个与设置页操作完全无关的
   * 副作用。这里只改本地草稿(不写盘),用户显式点「设为当前」再保存才会真正换源。
   */
  useEffect(() => {
    // `INITIAL_DOCUMENT` 是直连的 `BINANCE:BTCUSDT`。文档还没读到时它只是占位符,
    // 拿它同步会把 activeProvider 写成 `direct:binance` —— 之后真正的
    // `TENCENT.HOST` 文档到达,这个假偏好就会在保存时把图切走。
    if (settings === undefined || !documentReady) return;
    const provider = providerIdOf(documentState.symbol);
    if (settings.activeProvider === provider) return;
    // 插件 venue 不在设置里:写进草稿只会被 normalizeActive 规整掉,并在下一次保存时
    // 把图切回内置源。它在文档里的身份已经足够,不需要一个假的 activeProvider。
    if (!isKnownProvider(settings, provider)) return;
    const next = { ...settings, activeProvider: provider };
    settingsRef.current = next;
    setSettings(next);
  }, [documentState.symbol, settings, documentReady]);

  /*
   * 设置读取独立于文档:两者都失败时页面仍然要能画(各自 fail open)。重新读取
   * 只由对话框的重试驱动,所以这里以 `settingsReload` 为依赖,而不是每次渲染都读。
   */
  useEffect(() => {
    const shell = getShell();
    // 没有壳 = 没有 HTTP 客户端(组件被单独挂载)。这不是可重试的错误:不画错误,
    // 对话框会停在「正在读取」,与没有设置源的部署表现一致。
    if (shell === undefined) return undefined;
    settingsApiRef.current = shell.settings;
    let cancelled = false;
    void (async () => {
      /*
       * 两条读并联、各自失败:插件源读不到只该让插件 venue 缺席,不该把设置也拖成
       * 失败;反过来也一样。`Promise.all` 会让任意一条的失败吞掉另一条的成功。
       */
      const [settingsResult, sourcesResult] = await Promise.allSettled([
        shell.settings.read(),
        shell.settings.listSources(),
      ]);
      if (cancelled) return;

      const sources = sourcesResult.status === 'fulfilled' ? sourcesResult.value : [];
      const pluginIds = pluginVenueIdsOf(sources);
      pluginVenueIdsRef.current = pluginIds;
      for (const source of sources) {
        // 周期表是 Vela 的 info();晚登记也比不登记好,`info()` 每次读当下的表。
        /* v8 ignore next -- 解析器已经丢掉坏 venue;这里只是对形状再防一次。 */
        if (source.venue !== undefined) registerHostTimeframes(source.venue.id, source.venue.timeframes);
      }
      // 控制器可能已经建好了(文档先到):先补插件 venue,再补设置里的源。
      controllerRef.current?.ensureProviders(pluginIds);

      if (settingsResult.status === 'rejected') {
        // 失败开放:保留已经读到的(或出厂)设置,图表照常画。
        setSettingsError(describeError(settingsResult.reason));
        return;
      }
      const loaded = settingsResult.value;
      settingsRef.current = loaded;
      setSettings(loaded);
      setSettingsError(undefined);
      // 只注册不重设标的 —— 注册本身会解开「provider 还没到」的挂起加载。
      controllerRef.current?.ensureProviders(providerIdsOf(loaded, pluginIds));
    })();
    return () => { cancelled = true; };
  }, [settingsReload]);

  useEffect(() => {
    const shell = getShell();
    // 没有壳(组件被单独挂载,或壳已卸载)时只画框架:这不是可重试的错误。
    if (shell === undefined) return undefined;
    /*
     * 先把三个面取出来:嵌套函数(restore/persistMarket)里 TypeScript 不再沿用
     * `shell !== undefined` 的窄化,而这三个 const 在声明处就已经是确定形状。
     */
    const actions = shell.actions;
    const engines = shell.engines;
    const documents = props.slug === undefined
      ? shell.documents
      : shell.documentsFor(props.slug);

    /** Vela 的 workspace 状态写入 chart.json.workspace;CAS 与 root 摘要共用文档客户端。 */
    async function writeWorkspace(state: unknown): Promise<void> {
      for (let attempt = 0; ; attempt += 1) {
        const current = await documents.read();
        const result = await documents.commit({ workspace: state }, current.revision);
        if (result.ok) return;
        if (attempt === 0 && result.code === 'stale-revision' && 'revision' in result) continue;
        throw new Error('message' in result ? result.message : result.code);
      }
    }

    let workspaceWrite: Promise<void> = Promise.resolve();
    const queueWorkspaceWrite = (state: unknown): Promise<void> => {
      const next = workspaceWrite.then(() => writeWorkspace(state));
      workspaceWrite = next;
      return next;
    };
    const workspaceStorage = {
      async get() {
        try {
          const current = await documents.read();
          return current.document.workspace === undefined
            ? null
            : JSON.stringify(current.document.workspace);
        } catch {
          return null;
        }
      },
      set(_key: string, value: string) {
        const next = queueWorkspaceWrite(JSON.parse(value) as unknown).catch((error: unknown) => {
          setNotice(t('chart.notice.saveFailed', { message: describeError(error) }));
        });
        workspaceWrite = next;
        return next;
      },
    };

    let disposed = false;
    let controller: ChartController | undefined;
    let sync: DrawingSync | undefined;
    let unsubscribeStatus: (() => void) | undefined;

    /**
     * 把「这一张图」挂起的写入排空：画线同步 + Vela workspace 写入队列。
     *
     * 不做超时：调用方（标签页）自己与一个上限赛跑 —— 超时是**切换策略**，
     * 不是落盘语义，放在这里会让「卸载时的 flush」也跟着被截断。
     */
    const flushAll = async (): Promise<void> => {
      await Promise.allSettled([
        sync === undefined ? Promise.resolve() : sync.flush(),
        workspaceWrite,
      ]);
    };

    /*
     * 动作必须**同步**注册:宿主在页面 ready 之后才会下发动作,而 ready 由 tab 根的
     * effect 发出 —— 它排在页面的 effect 之后。异步注册会让第一秒里的动作全是
     * `action-unknown`,而那是"这个插件没有这个能力"的意思。
     */
    props.registerFlush?.(flushAll);
    const disposeActions = registerChartActions({
      actions,
      engines,
      controller: () => controllerRef.current,
      documents,
    });

    /** 把文档里的画线/指标铺回图上;失败只上报,不推翻已经画出来的图。 */
    async function restore(
      target: ChartController,
      drawings: ChartDocument['drawings'],
      studies: ChartDocument['studies'],
    ): Promise<void> {
      try {
        target.setDrawings(drawings);
        for (const study of studies) await target.addStudy(study);
      } catch (error) {
        setNotice(t('chart.notice.restoreFailed', { reason: describeError(error) }));
      }
    }

    /**
     * 用户在 **Vela 自己的工具栏**里换了市场:文档要跟上,否则刷新一次就丢。
     *
     * 先读文档比较一次:动作(`chart.set_symbol`)是**先提交再动画布**的,所以由动作
     * 驱动的市场变化在这里读到的文档已经是新值,不该再提交一遍(那会凭空多一个版本)。
     *
     * 撞车(stale-revision)只重读重提**一次**(与画线同步同一条纪律):另一个标签页
     * 在被接管前仍可能写一手,无限重试会变成两个页面互相顶掉对方。第二次仍失败就
     * 在状态行说明 —— 否则这次工具栏操作会静默消失。
     */
    async function persistMarket(symbol: string, timeframe: string): Promise<void> {
      /** 最终失败:开发日志 + 一条用户看得见的说明。 */
      const failed = (reason: string): void => {
        console.warn(`[dsh-invest] 图表市场变更未能保存:${reason}`);
        setMarketFailed(true);
      };
      try {
        for (let attempt = 0; ; attempt += 1) {
          const current = await documents.read();
          if (
            current.document.symbol === symbol
            && current.document.timeframe === timeframe
          ) {
            setMarketFailed(false);
            return;
          }
          const result = await documents.commit({ symbol, timeframe }, current.revision);
          if (result.ok) {
            setMarketFailed(false);
            return;
          }
          if (attempt === 0 && result.code === 'stale-revision' && 'revision' in result) {
            // 重读而不是用失败结果里的 revision:那一份是"拒绝时的快照",重读拿到的
            // 才是"现在能写进去的锚"。
            continue;
          }
          failed('message' in result ? result.message : result.code);
          return;
        }
      } catch (error) {
        // 保存失败不是画布故障:图已经是新市场,下一次读取会把它纠正回来。
        failed(describeError(error));
      }
    }

    /** 写回指标整份清单;与画线同一条纪律:失败只告警,不推翻已经画出来的图。 */
    async function persistStudies(studies: Study[]): Promise<void> {
      if (documentStateRef.current.degraded) return;
      try {
        for (let attempt = 0; ; attempt += 1) {
          const current = await documents.read();
          if (JSON.stringify(current.document.studies) === JSON.stringify(studies)) return;
          const result = await documents.commit({ studies }, current.revision);
          if (result.ok) return;
          if (attempt === 0 && result.code === 'stale-revision' && 'revision' in result) continue;
          setNotice(t('chart.notice.studiesFailed', { message: 'message' in result ? result.message : result.code }));
          return;
        }
      } catch (error) {
        setNotice(t('chart.notice.studiesFailed', { message: describeError(error) }));
      }
    }

    /** 写回图表类型;失败只在第一行提示,不把图切回去。 */
    async function persistPriceStyle(priceStyle: string): Promise<void> {
      if (documentStateRef.current.degraded) return;
      try {
        for (let attempt = 0; ; attempt += 1) {
          const current = await documents.read();
          if (current.document.priceStyle === priceStyle) return;
          const result = await documents.commit({ priceStyle }, current.revision);
          if (result.ok) return;
          if (attempt === 0 && result.code === 'stale-revision' && 'revision' in result) continue;
          setNotice(t('chart.notice.chartTypeFailed', { message: 'message' in result ? result.message : result.code }));
          return;
        }
      } catch (error) {
        setNotice(t('chart.notice.chartTypeFailed', { message: describeError(error) }));
      }
    }

    /** 视窗变化防抖写回;松手/停止缩放 250ms 后才提交。 */
    function scheduleView(from: number, to: number): void {
      if (documentStateRef.current.degraded) return;
      // 一根 bar / 空视窗不是可恢复的视图;写进去只会让下次打开只剩一根。
      if (!viewIsUsable({ from, to }, documentStateRef.current.timeframe)) return;
      if (viewTimer.current !== undefined) clearTimeout(viewTimer.current);
      viewTimer.current = setTimeout(() => {
        viewTimer.current = undefined;
        void (async () => {
          try {
            const current = await documents.read();
            if (current.document.view.from === from && current.document.view.to === to) return;
            const result = await documents.commit({ view: { from, to } }, current.revision);
            if (!result.ok) {
              setNotice(t('chart.notice.viewFailed', { message: 'message' in result ? result.message : result.code }));
            }
          } catch (error) {
            setNotice(t('chart.notice.viewFailed', { message: describeError(error) }));
          }
        })();
      }, 250);
    }

    /** 外观配置变化防抖写回(设置面板可能连续改多项)。 */
    function scheduleConfig(config: unknown): void {
      if (documentStateRef.current.degraded) return;
      if (configTimer.current !== undefined) clearTimeout(configTimer.current);
      configTimer.current = setTimeout(() => {
        configTimer.current = undefined;
        void (async () => {
          try {
            const current = await documents.read();
            if (JSON.stringify(current.document.config) === JSON.stringify(config)) return;
            const result = await documents.commit({ config }, current.revision);
            if (!result.ok) {
              setNotice(t('chart.notice.configFailed', { message: 'message' in result ? result.message : result.code }));
            }
          } catch (error) {
            setNotice(t('chart.notice.configFailed', { message: describeError(error) }));
          }
        })();
      }, 250);
    }

    void (async () => {
      let read: ReadResult;
      let degraded = false;
      try {
        read = await documents.read();
      } catch {
        // 读失败不是错误页:默认文档 + 降级标记(见文件头)。
        degraded = true;
        read = { document: DEFAULT_CHART_DOCUMENT, revision: 0, source: 'default' };
      }

      const document = read.document;
      const hasWorkspace = document.workspace !== undefined;
      const savedCustomLayout = dshExtensionsOf(document).customLayout;
      workspaceReadyRef.current = hasWorkspace;
      let created: ChartController | undefined;
      try {
        const vela = await import('../chart/vela-controller.ts');
        if (disposed) return;
        documentStateRef.current = {
          symbol: document.symbol,
          timeframe: document.timeframe,
          ...(document.priceStyle === undefined ? {} : { priceStyle: document.priceStyle }),
          source: read.source,
          degraded,
        };
        setDocumentState(documentStateRef.current);
        setDocumentReady(true);

        // 容器由本组件同步渲染,effect 运行时一定在。
        const canvas = canvasRef.current!;
        created = vela.createVelaController(canvas, {
          theme: vela.readDocumentTheme(),
          // 自定义数据源也要进 provider 表,否则保存之后图上的 `<id>.HOST` 无人认领。
          providers: vela.createVelaProviders(providerIdsOf(settingsRef.current, pluginVenueIdsRef.current)),
          engines: engineFactories(engines),
          initialLayout: '1',
          ...(savedCustomLayout === undefined ? {} : { registerLayouts: [savedCustomLayout] }),
          workspaceStorage,
          symbol: document.symbol,
          timeframe: document.timeframe,
          ...(hasWorkspace
            ? {}
            : {
              ...(document.priceStyle === undefined ? {} : { priceStyle: document.priceStyle }),
              ...(viewIsUsable(document.view, document.timeframe) ? { visibleRange: document.view } : {}),
              ...(document.config === undefined ? {} : { config: document.config }),
            }),
          onViewportChange: (from, to) => {
            if (workspaceReadyRef.current) return;
            scheduleView(from, to);
          },
          onConfigChange: (config) => {
            if (workspaceReadyRef.current) return;
            scheduleConfig(config);
          },
          onStudiesChange: (studies) => {
            if (workspaceReadyRef.current) return;
            void persistStudies(studies);
          },
          onPriceStyleChange: (style) => {
            documentStateRef.current = { ...documentStateRef.current, priceStyle: style };
            setDocumentState(documentStateRef.current);
            if (!workspaceReadyRef.current) void persistPriceStyle(style);
          },
          engine: engines.get('pine'),
          onWorkspaceChange: (info) => { setWorkspaceInfo(info); },
          onActiveCellChange: (symbol, timeframe) => {
            documentStateRef.current = { ...documentStateRef.current, symbol, timeframe };
            setDocumentState(documentStateRef.current);
          },
          onMarketChange: (symbol, timeframe) => {
            const previous = documentStateRef.current;
            documentStateRef.current = { ...previous, symbol, timeframe };
            setDocumentState(documentStateRef.current);
            /*
             * 页面自己的 `retry()` 走 `setMarket({data: []})`,Vela 会补发一个
             * **市场没变**的 `market:changed`。那种事件不能落盘:降级启动(读失败 →
             * 默认文档)时点重试,它会把默认的 `BINANCE:BTCUSDT` 写成文档内容,盖掉
             * 真正的那份。所以只有"确实换了市场"才提交。
             */
            if (previous.symbol === symbol && previous.timeframe === timeframe) return;
            if (!workspaceReadyRef.current) void persistMarket(symbol, timeframe);
          },
        });
        /*
         * 先挂引用再 `mount`:mount 可能抛(WebGL/Canvas 被禁用、CSP)。那时控制器
         * 内部已经造了一半的 workspace,必须能从引用上拆掉 —— 否则每次重开页面都
         * 泄漏一棵 Vela(它的 ResizeObserver 与事件订阅会一直活着)。
         */
        configureVelaExtensions({
          async read() {
            const current = await documents.read();
            return { extensions: dshExtensionsOf(current.document), revision: current.revision };
          },
          async update(mutator) {
            for (let attempt = 0; ; attempt += 1) {
              const current = await documents.read();
              const root = recordOf(current.document.extensions) ?? {};
              const nextRoot = { ...root, dshInvest: mutator(dshExtensionsOf(current.document)) };
              const result = await documents.commit({ extensions: nextRoot }, current.revision);
              if (result.ok) return;
              if (attempt === 0 && result.code === 'stale-revision' && 'revision' in result) continue;
              throw new Error('message' in result ? result.message : result.code);
            }
          },
          saveReplayInterval(intervalMs) {
            const current = settingsRef.current;
            const api = settingsApiRef.current;
            if (current === undefined || api === undefined) return;
            const next = { ...current, replay: { ...current.replay, intervalMs } };
            settingsRef.current = next;
            setSettings(next);
            void api.write(next).catch((error: unknown) => {
              setNotice(t('chart.notice.saveFailed', { message: describeError(error) }));
            });
          },
          locale() {
            return localeRef.current ?? (navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en');
          },
        });

        controller = created;
        controllerRef.current = created;
        // 先订阅状态再 mount:数据源命中的第一次 load:start/end 可能在 mount 内
        // 同步发生,晚订阅会永远停在"加载中"。
        unsubscribeStatus = created.onStatus((next) => {
          setStatus(next);
          // 一次成功装载之后,上一条"没保存/没恢复"的告警就过期了 —— 它不该继续盖住
          // 文档来源,否则用户会把一次已恢复的失败当成当前状态。
          if (next.kind === 'ready') {
            setNotice(undefined);
            setDetail(undefined);
          }
        });
        created.mount(canvas);
        setWorkspaceInfo(created.workspaceInfo());
      } catch (error) {
        created?.destroy();
        controller = undefined;
        controllerRef.current = undefined;
        /*
         * 初始化失败也必须停在一个**有文本**的状态上:留在"加载中"就是一个永恒的
         * 转圈。明细走 detail(翻译过),`status.message` 只留技术原因,不直接上屏。
         */
        const reason = describeError(error);
        setStatus({ kind: 'unavailable', message: reason });
        setDetail(t('chart.notice.initFailed', { reason }));
        return;
      }

      /*
       * 画线先起同步器、再铺文档:铺图走 `setDrawings`,它**不**触发变化订阅,
       * 所以顺序不影响"读入不被当成用户编辑"这条。先起同步器是为了让挂载与
       * 订阅之间不留 await 窗口(否则快速卸载会在一个已销毁的控制器上订阅)。
       *
       * 但**读失败的文档不能起同步器**:它会在提交前重读一次 revision(那时网络
       * 可能已经恢复),然后把整块 drawings 提交进一份从没读到过的文档 —— 真实的
       * 画线被静默覆盖。降级启动只画图,状态行会一直说明画线暂不保存。
       */
      if (!degraded && !hasWorkspace) {
        sync = createDrawingSync({
          controller: created,
          documents,
          onError: (error) => {
            setNotice(t('chart.notice.saveFailed', { message: error.message }));
          },
        });
        sync.start();
      }

      if (!hasWorkspace) {
        // 旧单图文档没有 workspace:先铺 root 的指标/画线,再把这一份状态升级成
        // Vela 的 workspace 文档。之后 root 只作为兼容摘要,不再参与恢复。
        void (async () => {
          try {
            await restore(created, document.drawings, document.studies);
            const state = created?.getWorkspaceState();
            if (state !== undefined) {
              await queueWorkspaceWrite(state);
              workspaceReadyRef.current = true;
              sync?.stop();
              sync = undefined;
            }
          } catch (error) {
            setNotice(t('chart.notice.saveFailed', { message: describeError(error) }));
          }
        })();
      }
    })();

    return () => {
      disposed = true;
      configureVelaExtensions(undefined);
      if (viewTimer.current !== undefined) clearTimeout(viewTimer.current);
      if (configTimer.current !== undefined) clearTimeout(configTimer.current);
      viewTimer.current = undefined;
      configTimer.current = undefined;
      disposeActions();
      unsubscribeStatus?.();
      props.registerFlush?.(undefined);
      controllerRef.current = undefined;
      void (async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          /*
           * **先落盘再停**:`stop()` 会丢掉未提交的变化(见 drawings.ts),而拖动后的
           * 1 秒内正好是"最容易被卸载打断"的窗口。但 flush 是一次真实 POST ——
           * 挂住时不能让它把整棵 Vela 留在内存里,所以与一个上限赛跑;无论谁先到,
           * `finally` 里都一定 stop + destroy。
           */
          await Promise.race([
            (async () => { await sync?.flush(); })(),
            new Promise<void>((resolve) => { timer = setTimeout(resolve, FLUSH_TIMEOUT_MS); }),
          ]);
        } finally {
          if (timer !== undefined) clearTimeout(timer);
          sync?.stop();
          controller?.destroy();
        }
      })();
    };
  }, []);

  const hintProvider = providerHintOf(settings, documentState.symbol);
  /*
   * 第一行同时是状态行。这里刻意不显示「直连 / 宿主缓存」这种实现细节:
   * 用户只需要知道当前是哪个数据源、现在能不能用、下一步该做什么。
   *
   * 顺序:加载/不可用的引导 > 一次性告警 > 初始化明细 > 文档来源。
   */
  const note = notice
    ?? (detail === undefined ? undefined : t('chart.status.detail', { message: detail }))
    ?? documentNote(documentState, t);
  const drawingsDisabled = documentState.degraded;
  const stateText = status.kind === 'loading'
    ? t('chart.status.loading')
    : status.kind === 'unavailable'
      ? t('chart.status.unavailable')
      : status.kind === 'unresolved'
        ? t('chart.status.unresolved')
        : undefined;
  const guide = status.kind === 'unavailable'
    ? t('chart.guide.unavailable')
    : status.kind === 'unresolved'
      ? t('chart.guide.unresolved')
      : note;
  const actionable = status.kind === 'unavailable' || status.kind === 'unresolved';
  const refresh = (): void => {
    window.location.reload();
  };

  /**
   * 保存设置,并把图表切到选中的数据源。
   *
   * 顺序是刻意的:先 PUT(宿主规整后的那份才是准),再登记 provider,最后才
   * `setSymbol` —— 反过来的话,切到一个刚加的自定义源会在 provider 还没登记时
   * 解析失败,而那次失败看起来像「保存把图弄坏了」。
   */
  const saveSettings = async (
    next: InvestSettings,
    options?: { readonly switchProvider?: boolean },
  ): Promise<InvestSettings> => {
    /*
     * 这次保存是不是一次**显式换源**?
     *
     * `activeProvider` 装不下插件 venue(它没有设置项),所以不能拿
     * `saved.activeProvider` 无条件重算标的 —— 打开 `TENCENT.HOST:600519` 只改代理
     * 会把图切成 `BINANCE.HOST:600519USDT`。判据是「用户选的源 != 当前文档的源」:
     * 相等 = 只是改设置,保留文档;不等 = 用户在设置页点了「设为当前」。
     */
    const documentProvider = providerIdOf(documentStateRef.current.symbol);
    // 对话框只有在设置读到之后才允许保存,而设置只能经壳读到 —— 这里一定有实例。
    const saved = await settingsApiRef.current!.write(next);
    settingsRef.current = saved;
    setSettings(saved);
    setSettingsError(undefined);
    const target = controllerRef.current;
    if (target !== undefined) {
      target.ensureProviders(providerIdsOf(saved, pluginVenueIdsRef.current));
      const provider = options?.switchProvider === true ? saved.activeProvider : documentProvider;
      // 保留当前 ticker:设置页换的是数据源,不是标的。
      const ticker = tickerForProvider(provider, tickerOf(documentStateRef.current.symbol));
      const symbol = `${providerSymbol(provider)}:${ticker}`;
      if (ticker !== '' && symbol !== documentStateRef.current.symbol) {
        try {
          await target.setSymbol(symbol);
          // 真实 Vela 会随后发 market:changed 落盘;先把页面身份更新掉,第一行
          // 不必等下一帧。失败时保留旧身份。
          const nextDocument = { ...documentStateRef.current, symbol };
          documentStateRef.current = nextDocument;
          setDocumentState(nextDocument);
        } catch (error) {
          setNotice(t('chart.notice.switchFailed', { reason: describeError(error) }));
        }
      }
    }
    return saved;
  };

  useEffect(() => { layoutOpenRef.current = layoutOpen; }, [layoutOpen]);

  useEffect(() => {
    const open = (): void => {
      if (layoutOpenRef.current) {
        setLayoutOpen(false);
        return;
      }
      const root = rootRef.current;
      const trigger = document.querySelector<HTMLElement>('button.vela-widget-action-left');
      if (root !== null && trigger !== null) {
        const box = trigger.getBoundingClientRect();
        const host = root.getBoundingClientRect();
        setLayoutPosition({
          left: Math.max(0, Math.min(box.left - host.left, host.width - 254)),
          top: box.bottom - host.top + 4,
        });
      }
      setWorkspaceOpen(false);
      setLayoutOpen(true);
    };
    window.addEventListener(OPEN_LAYOUT_EVENT, open);
    return () => { window.removeEventListener(OPEN_LAYOUT_EVENT, open); };
  }, []);

  useEffect(() => {
    const open = (): void => {
      setSettingsTab('trading');
      setDialogOpen(true);
    };
    window.addEventListener(OPEN_TRADING_SETTINGS_EVENT, open);
    return () => { window.removeEventListener(OPEN_TRADING_SETTINGS_EVENT, open); };
  }, []);

  useEffect(() => {
    if (!workspaceOpen) return;
    let cancelled = false;
    void (async () => {
      const bridge = currentVelaExtensionsBridge();
      /* v8 ignore next -- 工作区菜单在无 Vela 扩展桥的测试/轻量部署里也要能打开。 */
      if (bridge === undefined) return;
      try {
        const state = await bridge.read();
        if (cancelled) return;
        setSavedWorkspaces((state.extensions.workspaceLayouts ?? []).map((entry) => ({
          id: entry.id,
          name: entry.name,
          updatedAt: entry.updatedAt,
          state: entry.state,
        })));
      } catch {
        if (!cancelled) setSavedWorkspaces([]);
      }
    })();
    return () => { cancelled = true; };
  }, [workspaceOpen]);

  const saveWorkspace = async (): Promise<void> => {
    const state = controllerRef.current?.getWorkspaceState();
    const bridge = currentVelaExtensionsBridge();
    if (state === undefined || bridge === undefined) return;
    const entry = {
      id: `ws_${Date.now()}`,
      name: t('workspace.defaultName', { count: savedWorkspaces.length + 1 }),
      updatedAt: Date.now(),
      state,
    };
    await bridge.update((current) => ({
      ...current,
      workspaceLayouts: [entry, ...(current.workspaceLayouts ?? [])],
    }));
    setSavedWorkspaces((current) => [entry, ...current]);
  };

  const publishWorkspace = async (): Promise<void> => {
    const state = controllerRef.current?.getWorkspaceState();
    if (state === undefined) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(state, null, 2));
      setNotice(t('workspace.published'));
    } catch (error) {
      setNotice(t('workspace.publishFailed', { message: describeError(error) }));
    }
  };

  const deleteWorkspace = async (id: string): Promise<void> => {
    const bridge = currentVelaExtensionsBridge();
    if (bridge === undefined) return;
    await bridge.update((current) => ({
      ...current,
      workspaceLayouts: (current.workspaceLayouts ?? []).filter((entry) => entry.id !== id),
    }));
    setSavedWorkspaces((current) => current.filter((entry) => entry.id !== id));
  };

  const applyWorkspace = (id: string): void => {
    const entry = savedWorkspaces.find((item) => item.id === id);
    if (entry === undefined) return;
    controllerRef.current?.applyWorkspaceState(entry.state);
    setWorkspaceOpen(false);
  };

  const compact = settings?.general.compact === true;

  return (
    <div className={`dsh-invest-chart-root${compact ? ' dsh-invest-chart-compact' : ''}`} ref={rootRef}>

      <div className="dsh-invest-chart-header">
        <button
          type="button"
          className="dsh-invest-chart-workspace"
          onClick={() => { setWorkspaceOpen((open) => !open); setLayoutOpen(false); }}
          aria-label={t('workspace.title')}
          title={t('workspace.title')}
        >
          <FolderOpen size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>{t('workspace.name')}</span>
          <ChevronDown size={12} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <div className="dsh-invest-chart-header-info">
          <span className="dsh-invest-chart-provider">
            {t('chart.toolbar.provider', { provider: hintProvider })}
          </span>
          {stateText === undefined ? null : (
            <span className="dsh-invest-chart-state" data-state={status.kind}>
              {stateText}
            </span>
          )}
          {guide === undefined ? null : <span className="dsh-invest-chart-guide">{guide}</span>}
          {note === undefined || note === guide ? null : (
            <span className="dsh-invest-chart-guide">{note}</span>
          )}
          {drawingsDisabled ? (
            <span className="dsh-invest-chart-guide">{t('chart.notice.drawingsDisabled')}</span>
          ) : null}
          {marketFailed ? (
            <span className="dsh-invest-chart-guide">{t('chart.notice.marketFailed')}</span>
          ) : null}
          {actionable ? (
            <div className="dsh-invest-chart-guide-actions">
              <button
                type="button"
                className="dsh-invest-chart-guide-action"
                onClick={() => { setSettingsTab('general'); setDialogOpen(true); }}
              >
                {t('chart.action.settings')}
              </button>
              <button type="button" className="dsh-invest-chart-guide-action" onClick={refresh}>
                {t('chart.action.refresh')}
              </button>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="dsh-invest-chart-trade"
          aria-label={t('chart.action.strategy')}
          title={t('chart.action.strategy')}
          /* 交易工作区在**自己的** tab 里:切本页路径会让图表页没有回去的入口。 */
          onClick={() => { getShell()?.openTab(STRATEGY_TAB_ID); }}
        >
          <Wallet size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="dsh-invest-chart-settings"
          aria-label={t('chart.toolbar.settings')}
          title={t('chart.toolbar.settings')}
          onClick={() => { setSettingsTab('general'); setDialogOpen(true); }}
        >
          <SettingsIcon size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
      {workspaceOpen ? (
        <WorkspaceMenu
          t={t}
          layouts={savedWorkspaces}
          onNew={() => {
            controllerRef.current?.setLayout('1');
            setWorkspaceOpen(false);
          }}
          onSave={() => { void saveWorkspace(); }}
          onPublish={() => { void publishWorkspace(); }}
          onApply={applyWorkspace}
          onDelete={(id) => { void deleteWorkspace(id); }}
          onClose={() => { setWorkspaceOpen(false); }}
        />
      ) : null}
      {layoutOpen ? (
        <LayoutDialog
          t={t}
          layout={workspaceInfo}
          {...(layoutPosition === undefined ? {} : { position: layoutPosition })}
          onSelect={(id) => {
            controllerRef.current?.setLayout(id);
            setWorkspaceInfo((current) => controllerRef.current?.workspaceInfo() ?? current);
            setLayoutOpen(false);
          }}
          onCustom={(definition) => {
            controllerRef.current?.setLayoutDefinition(definition);
            setWorkspaceInfo((current) => controllerRef.current?.workspaceInfo() ?? current);
            void currentVelaExtensionsBridge()?.update((current) => ({ ...current, customLayout: definition }));
          }}
          onSync={(kind, enabled) => {
            controllerRef.current?.setSync(kind, enabled);
            setWorkspaceInfo((current) => controllerRef.current?.workspaceInfo() ?? current);
          }}
          onClose={() => { setLayoutOpen(false); }}
        />
      ) : null}
      <div className="dsh-invest-chart-canvas" ref={canvasRef} />
      <ChartTradingPanel
        t={t}
        {...(getShell()?.trading === undefined ? {} : { api: getShell()!.trading })}
        onConnect={() => { setSettingsTab('trading'); setDialogOpen(true); }}
        onSettings={() => { setSettingsTab('general'); setDialogOpen(true); }}
      />
      {dialogOpen ? (
        <PreferencesDialog
          t={t}
          initialTab={settingsTab}
          settings={settings}
          {...(settingsError === undefined ? {} : { error: settingsError })}
          onRetry={() => { setSettingsReload((count) => count + 1); }}
          onClose={() => { setDialogOpen(false); }}
          onSave={saveSettings}
          checkUpdate={() => settingsApiRef.current!.checkUpdate()}
          loadSources={() => settingsApiRef.current!.listSources()}
          {...(getShell()?.trading === undefined ? {} : { trading: getShell()!.trading })}
          version={PLUGIN_VERSION}
          build={BUILD_STAMP}
        />
      ) : null}
    </div>
  );
}
