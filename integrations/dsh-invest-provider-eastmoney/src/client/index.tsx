/**
 * 浏览器半入口:把七张东财卡片与六个详情注册到首页的席位。
 *
 * 卡片组件按 Task 19 注册的 id 对齐(`HOT_STOCKS_DATASET` 等,直接取自
 * `../shared/datasets.ts`)。首页的容器按同一个 id 从 `dsh-invest-home.cards` 取组件、
 * 从 `dsh-invest-home.card-details` 取详情 —— 两边写错一个字的表现是「装了但卡片一直
 * 显示组件未加载」,所以 id 只存一份。shared 模块是纯常量与类型,没有宿主依赖,
 * 可以安全地进浏览器产物。
 *
 * 静态 `inject` 只有 `slots`(外壳核心服务);首页与核心都只 `import type`,运行期
 * 由宿主的外部模块提供 —— value-import 会把它们的浏览器半打进本产物,变成两份状态。
 *
 * @module dsh-invest-provider-eastmoney/client
 */

import type { ComponentType } from 'react';
import type {
  HomeCardDetailProps,
  HomeCardDetailsSlotName,
  HomeCardsSlotName,
  HomeCardProps,
  HomeHotBoardCardsSlotName,
} from 'dsh-invest-home/client/service';
import type {
  InstrumentDetailFace,
  InvestDataApi,
  LocaleFace,
} from 'dsh-invest/client/service';
import { registerEastmoneyExecutorUi } from './executor-ui.tsx';
import { registerIntradayTab } from './intraday-tab.tsx';
import { setLocaleFace, translateNow } from './locale.ts';
import {
  ANOMALY_DATASET,
  CALENDAR_DATASET,
  CAPITAL_FLOW_DATASET,
  HOT_RANK_DATASET,
  IPO_DATASET,
  MONITOR_DATASET,
  DATA_CENTER_CARD,
  HOT_SECTORS_DATASET,
  HOT_STOCKS_DATASET,
  LHB_DATASET,
  LIMIT_UP_DATASET,
  LOCKUP_DATASET,
  MA_DATASET,
  ST_RISK_DATASET,
  TODAY_CARD,
} from '../shared/datasets.ts';
import { CalendarCard, CalendarDetail } from './cards/calendar.tsx';
import { CapitalFlowCard, CapitalFlowDetail } from './cards/capital-flow.tsx';
import { DataCenterCard } from './cards/data-center.tsx';
import { HotSectorsCard, HotSectorsDetail } from './cards/hot-sectors.tsx';
import { HotStocksCard, HotStocksDetail } from './cards/hot-stocks.tsx';
import { LimitUpCard, LimitUpDetail } from './cards/limit-up.tsx';
import {
  LhbCard,
  LhbDetail,
  LockupCard,
  LockupDetail,
  StRiskCard,
  StRiskDetail,
} from './cards/name-lists.tsx';
import { SignalCard, SignalDetail } from './cards/signal-lists.tsx';
import { MaCard, MaDetail } from './cards/ma.tsx';
import { TodayCard, TodayDetail } from './cards/today.tsx';
import { ensureStyles } from './styles.ts';

/** Cordis 插件名(= 包名,也是 ModuleLoader id)。 */
export const name = 'dsh-invest-provider-eastmoney';

/** 静态依赖:只有外壳核心服务 `slots`。 */
export const inject = ['slots'];

/** 卡片组件席位;类型来自首页的公开契约,值仍只写一次。 */
const HOME_CARDS_SLOT: HomeCardsSlotName = 'dsh-invest-home.cards';

/** 卡片详情组件席位。 */
const HOME_CARD_DETAILS_SLOT: HomeCardDetailsSlotName = 'dsh-invest-home.card-details';

/** 热榜卡片组件席位:宿主元数据用 `board: 'hotboard'` 注册的卡片只能挂在这里。 */
const HOME_HOTBOARD_CARDS_SLOT: HomeHotBoardCardsSlotName = 'dsh-invest-home.hotboard.cards';

/** 首页席位面的最小形状(只声明用到的方法)。 */
interface SlotsLike {
  inject(name: string, fn: () => (() => void) | void): () => void;
  register(spec: Record<string, unknown>, component: unknown): () => void;
  entries?(name: string): unknown;
}

/** 注入回来的服务容器（只用到 `get`）。 */
interface Injected {
  get(name: string): unknown;
}

/** 浏览器插件 context 的最小切面。 */
interface ClientCtx {
  effect(fn: () => (() => void) | void, label?: string): unknown;
  slots?: SlotsLike;
  inject?(deps: readonly string[], fn: (injected: Injected) => (() => void) | void): (() => void) | undefined;
}

/** `ctx.invest`：详情 tab 只需要详情槽与数据推送两面。 */
interface WatchlistLike {
  readonly features?: readonly string[];
  registerColumn?(column: unknown): () => void;
}

interface InvestLike {
  readonly features: readonly string[];
  readonly data: InvestDataApi;
  readonly instrumentDetail?: InstrumentDetailFace;
  readonly watchlist?: WatchlistLike;
}

/** `ctx.locale`：只读活动语言。 */
interface LocaleLike {
  getSnapshot(): { readonly active: string };
  subscribe(listener: () => void): () => void;
}

/** 一个组件注册项。 */
interface ComponentSpec<P> {
  readonly id: string;
  readonly Component: ComponentType<P>;
}

/** 七张卡(顺序只影响注册顺序,显示顺序由首页布局决定)。 */
const CARDS: readonly ComponentSpec<HomeCardProps>[] = [
  { id: TODAY_CARD, Component: TodayCard },
  { id: HOT_STOCKS_DATASET, Component: HotStocksCard },
  { id: HOT_SECTORS_DATASET, Component: HotSectorsCard },
  { id: LIMIT_UP_DATASET, Component: LimitUpCard },
  { id: CAPITAL_FLOW_DATASET, Component: CapitalFlowCard },
  { id: CALENDAR_DATASET, Component: CalendarCard },
  { id: MA_DATASET, Component: MaCard },
  // 静态入口:没有 dataset,也不注册详情;整卡与入口都切到一级页。
  { id: DATA_CENTER_CARD, Component: DataCenterCard },
  { id: ST_RISK_DATASET, Component: StRiskCard },
  { id: LOCKUP_DATASET, Component: LockupCard },
  { id: LHB_DATASET, Component: LhbCard },
  { id: MONITOR_DATASET, Component: SignalCard },
  { id: ANOMALY_DATASET, Component: SignalCard },
  { id: IPO_DATASET, Component: SignalCard },
  { id: HOT_RANK_DATASET, Component: SignalCard },
];

/**
 * 热榜面的两张卡:宿主元数据把它们的 `board` 标成 `hotboard`,组件必须挂到热榜
 * 卡片席位(发现席位的 renderSlot 看不到它们)。
 */
const HOTBOARD_CARDS: readonly ComponentSpec<HomeCardProps>[] = [
  { id: LHB_DATASET, Component: LhbCard },
  { id: HOT_RANK_DATASET, Component: SignalCard },
];

/** 六个详情,与卡片同 id 对齐。 */
const DETAILS: readonly ComponentSpec<HomeCardDetailProps>[] = [
  { id: TODAY_CARD, Component: TodayDetail },
  { id: HOT_STOCKS_DATASET, Component: HotStocksDetail },
  { id: HOT_SECTORS_DATASET, Component: HotSectorsDetail },
  { id: LIMIT_UP_DATASET, Component: LimitUpDetail },
  { id: CAPITAL_FLOW_DATASET, Component: CapitalFlowDetail },
  { id: CALENDAR_DATASET, Component: CalendarDetail },
  { id: MA_DATASET, Component: MaDetail },
  { id: ST_RISK_DATASET, Component: StRiskDetail },
  { id: LOCKUP_DATASET, Component: LockupDetail },
  { id: LHB_DATASET, Component: LhbDetail },
  { id: MONITOR_DATASET, Component: SignalDetail },
  { id: ANOMALY_DATASET, Component: SignalDetail },
  { id: IPO_DATASET, Component: SignalDetail },
  { id: HOT_RANK_DATASET, Component: SignalDetail },
];

/** 已经挂过本插件的席位面(同一页第二次挂载不再重复注册)。 */
const mounted = new WeakSet<object>();

/** `ctx.invest` 的形状再证：特征表、数据面与详情面缺一个就不注册 tab。 */
function investOf(value: unknown): InvestLike | undefined {
  const face = asRecord(value);
  if (face === null || !Array.isArray(face['features'])) return undefined;
  const data = asRecord(face['data']);
  if (data === null || typeof data['subscribe'] !== 'function') return undefined;
  return value as InvestLike;
}

/** `ctx.locale` 的形状再证：只要活动语言与订阅。 */
function localeOf(value: unknown): LocaleFace | undefined {
  const face = asRecord(value);
  if (face === null) return undefined;
  if (typeof face['getSnapshot'] !== 'function' || typeof face['subscribe'] !== 'function') return undefined;
  return value as LocaleFace;
}

/** 把未知值收窄成普通对象(数组不算)。 */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** 取席位面;核心服务缺席时什么都不做(不阻塞启动链)。 */
function slotsOf(ctx: ClientCtx): SlotsLike | undefined {
  const slots = ctx.slots;
  if (slots === undefined) return undefined;
  if (typeof slots.inject !== 'function' || typeof slots.register !== 'function') return undefined;
  return slots;
}

/**
 * 账本里是否已经坐着这个 id。
 *
 * 跨两次挂载时 runner 会给每次注册分配新的 priority,席位自带的同 id 去重不会触发;
 * 只有读原始账本才能挡住「同一张卡画两遍」。失败开放:探测不到就照常注册。
 * @param slots - 席位面。
 * @param name - 席位名。
 * @param id - 条目 id。
 * @returns 已在账本里时为 true。
 */
function isSeated(slots: SlotsLike, name: string, id: string): boolean {
  let entries: unknown;
  try {
    entries = slots.entries?.(name);
  } catch {
    return false;
  }
  if (!Array.isArray(entries)) return false;
  for (const entry of entries) {
    const options = asRecord(asRecord(entry)?.['options']);
    if (options?.['id'] === id || options?.['key'] === id) return true;
  }
  return false;
}

/**
 * 逐项注册;单项失败不影响其余项,返回撤销全部成功项的 disposer。
 * @param slots - 席位面。
 * @param slot - 席位名。
 * @param specs - 组件注册项。
 * @returns 撤销函数。
 */
function registerAll<P>(slots: SlotsLike, slot: string, specs: readonly ComponentSpec<P>[]): () => void {
  const disposers: Array<() => void> = [];
  for (const spec of specs) {
    if (isSeated(slots, slot, spec.id)) continue;
    try {
      disposers.push(slots.register({ name: slot, id: spec.id }, spec.Component));
    } catch {
      // 一个 id 撞了(或席位没声明)不该挡住另外两个。
    }
  }
  return () => {
    for (const dispose of [...disposers].reverse()) {
      try {
        dispose();
      } catch {
        // 宿主可能已经先清理了;清理链不能因此中断。
      }
    }
  };
}

/**
 * 把一段注册挂进 effect 生命周期;`slots.inject` 在席位声明之后才跑。
 * @param ctx - 浏览器 context。
 * @param slots - 席位面。
 * @param slot - 席位名。
 * @param specs - 组件注册项。
 * @param label - effect 的诊断名。
 */
function injectSlot<P>(
  ctx: ClientCtx,
  slots: SlotsLike,
  slot: string,
  specs: readonly ComponentSpec<P>[],
  label: string,
): void {
  ctx.effect(() => {
    try {
      return slots.inject(slot, () => registerAll(slots, slot, specs));
    } catch {
      return () => {};
    }
  }, label);
}

/**
 * 把「分时」tab 注册进核心的标的详情插槽。
 *
 * 与卡片是两条注入：`invest` 缺席只少这一个 tab；`locale` 晚到只让标题先用
 * 默认语言。语言面要单独跟，是因为 tab 标题（`title()`）没有 `DetailContext`。
 * @param ctx - 浏览器半 context。
 */
function registerIntraday(ctx: ClientCtx): void {
  if (typeof ctx.effect !== 'function' || typeof ctx.inject !== 'function') return;
  ctx.effect(() => {
    let disposeTab: (() => void) | undefined;
    const offLocale = ctx.inject?.(['locale'], (injected) => {
      setLocaleFace(localeOf(injected.get('locale')));
    });
    const offInvest = ctx.inject?.(['invest'], (injected) => {
      const invest = investOf(injected.get('invest'));
      if (invest === undefined) return;
      if (!invest.features.includes('instrumentDetailSlots')) return;
      const detail = invest.instrumentDetail;
      if (detail === undefined || typeof detail.slots?.registerTab !== 'function') return;
      disposeTab?.();
      disposeTab = undefined;
      try {
        disposeTab = registerIntradayTab(detail, invest.data);
      } catch {
        // 旧宿主或同 id 已经坐着：少一个 tab，不影响卡片。
      }
    });
    return () => {
      offInvest?.();
      offLocale?.();
      disposeTab?.();
      disposeTab = undefined;
      setLocaleFace(undefined);
    };
  }, 'eastmoney:intraday-tab');
}

/**
 * 注册自选参考列；核心或自选面缺席只少两列。
 * @param ctx - 浏览器半 context。
 */
function registerColumns(ctx: ClientCtx): void {
  if (typeof ctx.inject !== 'function') return;
  ctx.inject(['invest'], (injected) => {
    const invest = investOf(injected.get('invest'));
    if (invest === undefined || !invest.features.includes('watchlist')) return;
    const watchlist = invest.watchlist;
    if (
      watchlist === undefined
      || typeof watchlist.registerColumn !== 'function'
      || !Array.isArray(watchlist.features)
      || !watchlist.features.includes('watchlist:columns')
    ) {
      return;
    }
    const disposers: Array<() => void> = [];
    const cell = (field: string) => ({ quote }: { quote?: { cells?: Readonly<Record<string, number | string>> } }) => {
      const value = quote?.cells?.[field];
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    };
    const add = (column: unknown): void => {
      try {
        const dispose = watchlist.registerColumn?.(column);
        if (dispose !== undefined) disposers.push(dispose);
      } catch {
        // 旧宿主或同 id 已经坐着：少一列，不影响其余。
      }
    };
    const turnover = cell('turnover');
    const pe = cell('pe');
    add({
      id: 'eastmoney:turnover',
      title: () => translateNow()('column.turnover'),
      width: 72,
      align: 'right',
      data: ['turnover'],
      requires: ['watchlist:columns'],
      cell: ({ quote }: { quote?: { cells?: Readonly<Record<string, number | string>> } }) => {
        const value = turnover({ quote });
        return value === undefined ? '—' : `${value.toFixed(2)}%`;
      },
    });
    add({
      id: 'eastmoney:pe',
      title: () => translateNow()('column.pe'),
      width: 68,
      align: 'right',
      data: ['pe'],
      requires: ['watchlist:columns'],
      cell: ({ quote }: { quote?: { cells?: Readonly<Record<string, number | string>> } }) => {
        const value = pe({ quote });
        return value === undefined ? '—' : value.toFixed(2);
      },
    });
    return () => {
      for (const dispose of disposers.reverse()) {
        try {
          dispose();
        } catch {
          // 清理链不能中断。
        }
      }
    };
  });
}

/**
 * 浏览器半入口。
 * @param ctx - 浏览器插件 context。
 */
export function apply(ctx: ClientCtx): void {
  ensureStyles();
  registerEastmoneyExecutorUi(ctx as ClientCtx & { effect?: (fn: () => () => void, label?: string) => void });
  registerIntraday(ctx);
  registerColumns(ctx);
  const slots = slotsOf(ctx);
  if (slots === undefined) return;
  if (mounted.has(slots)) return;
  if (typeof ctx.effect !== 'function') return;
  mounted.add(slots);
  ctx.effect(() => () => { mounted.delete(slots); }, 'eastmoney:mount-guard');
  injectSlot(ctx, slots, HOME_CARDS_SLOT, CARDS, 'eastmoney:cards');
  injectSlot(ctx, slots, HOME_HOTBOARD_CARDS_SLOT, HOTBOARD_CARDS, 'eastmoney:hotboard-cards');
  injectSlot(ctx, slots, HOME_CARD_DETAILS_SLOT, DETAILS, 'eastmoney:card-details');
}
