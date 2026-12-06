/**
 * 图表扩展面的**契约类型**（除 `CONTRIBUTION_KINDS` 这个常量外无运行期代码；
 * 那个常量是给注册表与诊断用的种类清单，`client/service.ts` 的 `export type *`
 * 不会把它带出去）。
 *
 * 子插件从这里拿到的每一个回调入参都是**本文件定义的对象**，不是 Vela 的对应物：
 * `ctx.invest.chart` 的适配层负责把 Vela 的 `WidgetContext` / `DataControl` /
 * `NativeIndicatorContext` 换成这些形状。插件因此永远不需要 value-import
 * `@luxalgo/vela`（那会在它自己的 bundle 里造出第二份注册表）。
 *
 * 经 `dsh-invest/client/service` 的类型出口暴露；那个文件只许 `export type *`。
 *
 * @module dsh-invest/shared/chart-contributions/types
 */

import type { DepthSnapshot } from '../detail.ts';
import type { ChartInstrument } from '../document.ts';
import type { ContractSpec, MarketFamily } from '../invest/identity.ts';
import type { ChartTypeSettingsSection } from './settings.ts';

/** 一根 K 线；`time` 是 epoch 毫秒。 */
export interface ContributionBar {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume?: number;
}

/** 标的描述（与 Vela 的 `SymbolDescriptor` 结构兼容，但由核心拥有）。 */
export interface ContributionSymbol {
  readonly ticker: string;
  readonly description?: string;
  readonly type?: string;
  readonly price?: number;
  readonly eventId?: string;
  readonly eventTitle?: string;
  readonly outcomeIndex?: number;
}

/** 标的元数据里插件真正会读的那几个字段。 */
export interface ContributionSymbolInfo {
  readonly ticker?: string;
  readonly tickerid?: string;
  readonly prefix?: string;
  readonly description?: string;
  readonly basecurrency?: string;
  readonly currency?: string;
  readonly mintick?: number;
  readonly pricescale?: number;
  readonly timezone?: string;
  readonly session?: string;
}

/** 一个 venue 能力声明。 */
export interface ContributionCapabilities {
  readonly enumerate: boolean;
  readonly stream: boolean;
  readonly symbolInfo: boolean;
}

/** 宿主行情面的只读端口。数据一律经宿主的 `/dsh-invest/data/:venue/*`。 */
export interface MarketApi {
  bars(query: {
    readonly venue: string;
    readonly ticker: string;
    /**
     * 规范市场键。调用方手里已有它时直传 —— 否则实现只能从 ticker 前缀里拆，
     * 那是 `VENUE:MARKET:TICKER` 的语法，不是行情面协议。
     */
    readonly market?: string;
    readonly timeframe: string;
    readonly limit?: number;
    readonly from?: number;
    readonly to?: number;
    readonly session?: 'regular' | 'extended';
  }): Promise<readonly ContributionBar[]>;
  symbols(venue: string): Promise<readonly ContributionSymbol[]>;
  symbolInfo(venue: string, ticker: string): Promise<ContributionSymbolInfo | undefined>;
  capabilities(venue: string, ticker?: string): Promise<ContributionCapabilities>;
  subscribe(
    query: {
      readonly venue: string;
      readonly ticker: string;
      /** 规范市场键；缺省时实现从 ticker 前缀兜底（旧文档）。 */
      readonly market?: string;
      readonly timeframe: string;
      readonly session?: 'regular' | 'extended';
    },
    onBar: (bar: ContributionBar) => void,
  ): () => void;
  /**
   * 盘口快照。有 mux 端口时走 market 的 `orderbook`；没有时返回 undefined，
   */
  book?(
    query: {
      readonly venue: string;
      readonly ticker: string;
      readonly family?: MarketFamily;
      readonly contract?: ContractSpec;
      readonly session?: 'regular' | 'extended';
    },
    onBook: (book: DepthSnapshot) => void,
    onError?: (code: string, message: string) => void,
  ): (() => void) | undefined;
}

/** 时间轴标记。不是注册表：随 api 走，面板/动作卸载时一起消失。 */
export interface MarksApi {
  add(mark: unknown): void;
  set(marks: readonly unknown[]): void;
  remove(id: string): void;
  clear(): void;
  defineGroup(group: unknown): void;
}

/**
 * 打开标的搜索时额外带的上下文:从自选面板打开时用它标出/加入自选。
 *
 * 只读快照,不把自选文档塞进图表层;`onAdd` 由调用方实现写路径。
 */
export interface SymbolSearchContext {
  /** 当前自选里的标的(`venue:ticker` 原样)。 */
  readonly watchlist?: readonly string[];
  /** 加入自选;返回是否成功。 */
  readonly onAdd?: (symbol: string) => Promise<boolean>;
  /** 可写入的自选分组。 */
  readonly groups?: readonly { readonly id: string; readonly label: string }[];
  /**
   * 把一批标的写入指定分组;行内星标与分组下拉使用。
   *
   * 第三个参数是候选的结构化字段(provider/ticker/market):多市场 venue 的同名
   * ticker 只有靠它才写得对;实现可以只用前两个参数。
   */
  readonly onAddToGroup?: (
    symbols: readonly string[],
    groupId: string,
    entries?: readonly {
      readonly instrumentId: string;
      readonly provider: string;
      readonly ticker: string;
      readonly market?: string;
      readonly name?: string;
    }[],
  ) => Promise<boolean>;
}

/** 所有回调入参的公共面。字段是 live getter，按调用现场构造，不许缓存。 */
export interface ChartApi {
  /** 注册者自己的命名空间 id（`<plugin>:<local>`）。 */
  readonly id: string;
  readonly locale: 'zh' | 'en';
  readonly symbol: string;
  readonly timeframe: string;
  readonly priceStyle: string;
  readonly live: boolean;
  readonly session?: 'regular' | 'extended';
  /** 当前活动的结构化标的；已知时面板不再从 `symbol` 拆。 */
  readonly instrument?: ChartInstrument;
  setSymbol(symbol: string): void;
  /** 结构化换标的：市场轴/类型直接带下去，不拼 `VENUE:MARKET:TICKER`。 */
  setSymbolWithInstrument(instrument: ChartInstrument): void;
  setTimeframe(timeframe: string): void;
  setPriceStyle(style: string): void;
  openSymbolSearch(query?: string, context?: SymbolSearchContext): void;
  togglePanel(id: string, open?: boolean): void;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  readonly market: MarketApi;
  /** 时间轴标记（换市场时核心清空并通知，插件可重新铺）。 */
  readonly marks: MarksApi;
  /** 订阅换标的/周期（核心在 active cell 的 market:changed 上通知）。 */
  onMarketChange(listener: () => void): () => void;
}

/** 面板拿到的 api：多一个标题栏槽位、底部停靠与最大化。 */
export interface PanelApi extends ChartApi {
  readonly headerSlot?: HTMLElement;
  dockStrip(element: HTMLElement): () => void;
  setMaximized(maximized: boolean): void;
}

/** 右键菜单里的位置（只有 context 目标有）。 */
export interface ContributionPointer {
  readonly price: number | null;
  readonly time: number | null;
  readonly paneKind: 'price' | 'study' | null;
}

/** 顶栏 / 右键动作拿到的 api。 */
export interface ActionApi extends ChartApi {
  readonly pointer?: ContributionPointer;
}

/** 图表类型的数据引擎与原生指标共用的 api（不含 `setSymbol` —— 它们不该驱动图）。 */
export interface EngineApi {
  readonly symbol: string;
  readonly timeframe: string;
  readonly live: boolean;
  readonly session?: 'regular' | 'extended';
  bars(): readonly ContributionBar[];
  pushData(data: unknown): void;
  pushPending(ranges: ReadonlyArray<readonly [number, number]>): void;
  readonly market: MarketApi;
}

/** 一个数据引擎（图表类型用）。生命周期由 Vela 调：进入样式 start、离开 suspend、销毁 stop。 */
export interface SeriesEngine {
  start(api: EngineApi): void;
  suspend(): void;
  resume(): void;
  stop(): void;
  onViewport?(range: { readonly from: number; readonly to: number }): void;
  onBars?(): void;
  onSettings?(values: Record<string, unknown>): void;
}

/** 一个原生指标实例。`start` 的 api 比数据引擎多 `id` / `emit` / `setStatus`。 */
export interface NativeIndicatorInstance {
  start(
    api: EngineApi & {
      readonly id: string;
      emit(output: unknown): void;
      setStatus?(status: 'loading' | 'live' | 'idle'): void;
    },
    inputs: Record<string, unknown>,
  ): void;
  onBars(): void;
  onViewport(range: { readonly from: number; readonly to: number }): void;
  setInputs(inputs: Record<string, unknown>): void;
  suspend(): void;
  resume(): void;
  stop(): void;
}

/** 所有贡献的公共字段。 */
export interface ContributionBase {
  /** `<plugin>:<local>`（核心自带用 `dsh-invest-*`）。 */
  readonly id: string;
}

/** 一个侧栏面板。核心开 host div 并把它交给 `mount`；不给 Vela 的 `ctx`。 */
export interface ChartPanelContribution extends ContributionBase {
  readonly title: string | (() => string);
  readonly icon: string;
  /** 面板自己管滚动：核心把 Vela 面板 body 的 padding/overflow 松开，销毁时还原。 */
  readonly fill?: boolean;
  readonly order?: number;
  readonly width?: number;
  readonly minWidth?: number;
  readonly maxWidth?: number;
  readonly resizable?: boolean;
  readonly overlay?: boolean;
  readonly maximizable?: boolean;
  mount(container: HTMLElement, api: PanelApi): (() => void) | void;
  onOpen?(): void;
}

export type ChartActionTarget = 'topbar' | 'context:body' | 'context:price-axis' | 'context:time-axis';

/** 一个顶栏按钮或右键菜单项。 */
export interface ChartActionContribution extends ContributionBase {
  readonly target: ChartActionTarget;
  readonly label: string | (() => string);
  readonly icon?: string;
  readonly order?: number;
  readonly align?: 'left' | 'right';
  when?(api: ActionApi): boolean;
  run(api: ActionApi): void | Promise<void>;
}

/** 一个图标（原始 `<svg>` 标记）。 */
export interface ChartIconContribution extends ContributionBase {
  readonly svg: string;
}

/** 标的排序：返回分数，小的在前；`undefined` = 不参与（排在已排序的后面）。 */
export interface ChartRankContribution extends ContributionBase {
  rank(symbol: ContributionSymbol): number | undefined;
}

/** 插件自己的一段持久状态，落在 workspace 的 ext 袋里（即 chart.json.workspace）。 */
export interface ChartStateContribution extends ContributionBase {
  readonly scope: 'global' | 'cell';
  serialize(api: ChartApi): unknown;
  restore(payload: unknown, api: ChartApi): void;
}

/** 一个图表类型（价格样式）。 */
export interface ChartTypeContribution extends ContributionBase {
  readonly label?: string;
  /** **原始 `<svg>` 标记**（Vela 的图表类型图标就是这个形状，不是图标 id）。 */
  readonly icon?: string;
  readonly barTransform?: {
    full(raw: readonly ContributionBar[]): readonly ContributionBar[];
    next(raw: ContributionBar, previous: ContributionBar | undefined): ContributionBar;
  };
  readonly tickerModifier?: boolean;
  readonly basePainting?: 'candles' | 'none';
  /** 图表设置对话框里的一段；形状见 settings.ts（已经镜像，不引用 Vela 类型）。 */
  readonly settings?: ChartTypeSettingsSection;
  dataEngine?(): SeriesEngine;
}

/** 一个原生指标类型。`type` 缺省等于 `domIdOf(id)`。 */
export interface NativeIndicatorContribution extends ContributionBase {
  readonly type?: string;
  readonly title: string;
  readonly shortTitle?: string;
  readonly paneHint: 'price' | 'new';
  readonly overlay: boolean;
  readonly legend?: boolean;
  readonly multiInstance?: boolean;
  readonly reactsToViewport?: boolean;
  readonly beta?: boolean;
  inputsSchema(): readonly unknown[];
  defaultInputs(): Record<string, unknown>;
  create(): NativeIndicatorInstance;
  isSupported?(api: EngineApi): boolean | Promise<boolean>;
}

/** 一个渲染层。**唯一不拿 api 的接缝**：`create()` 无参，靠别人推给 channel 的数据工作。 */
export interface ChartLayerContribution extends ContributionBase {
  readonly placement?: 'below-data' | 'above-data';
  readonly repaintOnCursor?: boolean;
  create(): {
    mount(canvas: HTMLCanvasElement): void;
    render(args: unknown): void;
    animating?(): boolean;
    modulateBase?(args: unknown): unknown;
    destroy?(): void;
  };
}

/** 一个布局定义。纯数据，形状由 Vela 的 `LayoutDefinition` 决定。 */
export interface ChartLayoutContribution extends ContributionBase {
  readonly definition: unknown;
}

/** 图例上的一枚动作按钮。 */
export interface ChartLegendActionContribution extends ContributionBase {
  readonly icon: string;
  readonly tooltip: string;
  readonly order?: number;
  when?(api: ChartApi, indicator: { readonly id: string; readonly title: string; readonly source?: string }): boolean;
  run(api: ChartApi, indicator: { readonly id: string; readonly title: string; readonly source?: string }): void;
}

/** 图例上的一条气泡（返回纯数据；里面的 `run` 由核心包一层 api）。 */
export interface ChartLegendCalloutContribution extends ContributionBase {
  readonly order?: number;
  callout(indicator: { readonly id: string; readonly title: string; readonly source?: string }): unknown;
}

/** 一种语言的默认脚本引擎。 */
export interface ChartDefaultEngineContribution extends ContributionBase {
  readonly language: string;
  make(): unknown;
}

/** 一个挂进工作区的附件。 */
export interface ChartAttachmentContribution extends ContributionBase {
  mount(api: ChartApi): (() => void) | void;
}

/** 一条键盘绑定。 */
export interface ChartKeybindingContribution extends ContributionBase {
  /** 快捷键帮助里显示的名字；缺省用 id。 */
  readonly label?: string;
  readonly keys: string | readonly string[];
  when?(api: ChartApi): boolean;
  run(api: ChartApi): void;
}

/** `ctx.invest.chart`：14 个注册方法，全部返回 disposer。 */
export interface ChartContributionRegistry {
  panel(contribution: ChartPanelContribution): () => void;
  action(contribution: ChartActionContribution): () => void;
  icon(contribution: ChartIconContribution): () => void;
  rank(contribution: ChartRankContribution): () => void;
  state(contribution: ChartStateContribution): () => void;
  chartType(contribution: ChartTypeContribution): () => void;
  nativeIndicator(contribution: NativeIndicatorContribution): () => void;
  layer(contribution: ChartLayerContribution): () => void;
  layout(contribution: ChartLayoutContribution): () => void;
  legendAction(contribution: ChartLegendActionContribution): () => void;
  legendCallout(contribution: ChartLegendCalloutContribution): () => void;
  defaultEngine(contribution: ChartDefaultEngineContribution): () => void;
  attachment(contribution: ChartAttachmentContribution): () => void;
  keybinding(contribution: ChartKeybindingContribution): () => void;
}

/** 注册表的种类；诊断与 diff 都用它。 */
export const CONTRIBUTION_KINDS = [
  'panel', 'action', 'icon', 'rank', 'state', 'chartType', 'nativeIndicator',
  'layer', 'layout', 'legendAction', 'legendCallout', 'defaultEngine', 'attachment', 'keybinding',
] as const;

/** 一种注册表。 */
export type ContributionKind = (typeof CONTRIBUTION_KINDS)[number];
