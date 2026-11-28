/**
 * 浏览器半入口：把「成交趋势」「全球机会」两张卡与详情注册到首页的席位。
 *
 * 卡片组件按 host 半注册的 id 对齐（`TURNOVER_DATASET` / `GLOBAL_CARD_ID`，直接
 * 取自 `../shared/datasets.ts`）。首页的容器按同一个 id 从 `dsh-invest-home.cards`
 * 取组件、从 `dsh-invest-home.card-details` 取详情 —— 两边写错一个字的表现是
 * 「装了但卡片一直显示组件未加载」，所以 id 只存一份。shared 模块是纯常量与类型，
 * 没有宿主依赖，可以安全地进浏览器产物。
 *
 * 静态 `inject` 只有 `slots`（外壳核心服务）；首页与核心都只 `import type`，运行期
 * 由宿主的外部模块提供 —— value-import 会把它们的浏览器半打进本产物，变成两份状态。
 *
 * @module dsh-invest-provider-tencent-finance/client
 */

import type { ComponentType } from 'react';
import type {
  HomeCardDetailProps,
  HomeCardDetailsSlotName,
  HomeCardsSlotName,
  HomeCardProps,
} from 'dsh-invest-home/client/service';
import { fullCardId, localOfCardId } from 'dsh-invest-home/card-id';
import type { LocaleFace } from 'dsh-invest/client/service';
import { GLOBAL_CARD_ID, TURNOVER_DATASET } from '../shared/datasets.ts';
import { setLocaleFace, translateNow } from './locale.ts';
import { GlobalCard, GlobalDetail } from './cards/global.tsx';
import { TurnoverCard, TurnoverDetail } from './cards/turnover.tsx';
import { ensureStyles } from './styles.ts';

/** Cordis 插件名（= 包名，也是 ModuleLoader id）。 */
export const name = 'dsh-invest-provider-tencent-finance';

/** 静态依赖：只有外壳核心服务 `slots`。 */
export const inject = ['slots'];

/** 卡片组件席位；类型来自首页的公开契约，值仍只写一次。 */
const HOME_CARDS_SLOT: HomeCardsSlotName = 'dsh-invest-home.cards';

/** 卡片详情组件席位。 */
const HOME_CARD_DETAILS_SLOT: HomeCardDetailsSlotName = 'dsh-invest-home.card-details';

/** 首页席位面的最小形状（只声明用到的方法）。 */
interface SlotsLike {
  inject(name: string, fn: () => (() => void) | void): () => void;
  register(spec: Record<string, unknown>, component: unknown): () => void;
  entries?(name: string): unknown;
}

/** 浏览器插件 context 的最小切面。 */
interface ClientCtx {
  readonly fiber?: { readonly name?: string };
  effect(fn: () => (() => void) | void, label?: string): unknown;
  slots?: SlotsLike;
  inject?(
    deps: readonly string[],
    fn: (injected: { get(name: string): unknown }) => (() => void) | void,
  ): (() => void) | void;
}

/** 一个组件注册项。 */
interface ComponentSpec<P> {
  readonly id: string;
  readonly Component: ComponentType<P>;
}

/** 卡片；id 是首页布局里的卡片 id（与 host 元数据逐字一致）。 */
const CARDS: readonly ComponentSpec<HomeCardProps>[] = [
  { id: TURNOVER_DATASET, Component: TurnoverCard },
  // 全球机会的数据是 `sina:global`，卡片 id 仍是 seed 的 `tencent:global`。
  { id: GLOBAL_CARD_ID, Component: GlobalCard },
];

/** 详情，与卡片同 id 对齐。 */
const DETAILS: readonly ComponentSpec<HomeCardDetailProps>[] = [
  { id: TURNOVER_DATASET, Component: TurnoverDetail },
  { id: GLOBAL_CARD_ID, Component: GlobalDetail },
];

/** 已经挂过本插件的席位面（同一页第二次挂载不再重复注册）。 */
const mounted = new WeakSet<object>();

/** 把未知值收窄成普通对象（数组不算）。 */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** 取席位面；核心服务缺席时什么都不做（不阻塞启动链）。 */
function slotsOf(ctx: ClientCtx): SlotsLike | undefined {
  const slots = ctx.slots;
  if (slots === undefined) return undefined;
  if (typeof slots.inject !== 'function' || typeof slots.register !== 'function') return undefined;
  return slots;
}

/**
 * 账本里是否已经坐着这个 id。
 *
 * 跨两次挂载时 runner 会给每次注册分配新的 priority，席位自带的同 id 去重不会触发；
 * 只有读原始账本才能挡住「同一张卡画两遍」。失败开放：探测不到就照常注册。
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
 * 逐项注册；单项失败不影响其余项，返回撤销全部成功项的 disposer。
 * @param slots - 席位面。
 * @param slot - 席位名。
 * @param specs - 组件注册项。
 * @returns 撤销函数。
 */
function registerAll<P>(slots: SlotsLike, slot: string, specs: readonly ComponentSpec<P>[], owner: string): () => void {
  const disposers: Array<() => void> = [];
  for (const spec of specs) {
    const id = fullCardId(owner, localOfCardId(spec.id) ?? spec.id);
    if (isSeated(slots, slot, id)) continue;
    try {
      disposers.push(slots.register({ name: slot, id }, spec.Component));
    } catch {
      // 一个 id 撞了（或席位没声明）不该挡住其余项。
    }
  }
  return () => {
    for (const dispose of [...disposers].reverse()) {
      try {
        dispose();
      } catch {
        // 宿主可能已经先清理了；清理链不能因此中断。
      }
    }
  };
}

/**
 * 把一段注册挂进 effect 生命周期；`slots.inject` 在席位声明之后才跑。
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
  owner: string,
): void {
  ctx.effect(() => {
    try {
      return slots.inject(slot, () => registerAll(slots, slot, specs, owner));
    } catch {
      return () => {};
    }
  }, label);
}

/**
 * 注册参考自选列；核心或语言面缺席只少一列，不影响卡片。
 * @param ctx - 浏览器插件 context。
 */
function registerColumns(ctx: ClientCtx): void {
  if (typeof ctx.inject !== 'function') return;
  ctx.inject(['invest', 'locale'], (injected) => {
    const locale = asRecord(injected.get('locale'));
    if (
      locale !== null
      && typeof locale['getSnapshot'] === 'function'
      && typeof locale['subscribe'] === 'function'
    ) {
      setLocaleFace(locale as unknown as LocaleFace);
    }
    const stopLocale = (): void => { setLocaleFace(undefined); };
    const invest = asRecord(injected.get('invest'));
    const features = invest?.['features'];
    if (invest === null || !Array.isArray(features) || !features.includes('watchlist')) return stopLocale;
    const watchlist = asRecord(invest['watchlist']);
    const watchlistFeatures = watchlist?.['features'];
    const register = watchlist?.['registerColumn'];
    if (
      watchlist === null
      || !Array.isArray(watchlistFeatures)
      || !watchlistFeatures.includes('watchlist:columns')
      || typeof register !== 'function'
    ) {
      return stopLocale;
    }
    let dispose: (() => void) | undefined;
    try {
      dispose = (register as (column: unknown) => () => void).call(watchlist, {
        id: 'tencent:open',
        title: () => translateNow()('column.open'),
        width: 84,
        align: 'right',
        data: ['open'],
        requires: ['watchlist:columns'],
        cell: ({ quote }: { quote?: { cells?: Readonly<Record<string, number | string>> } }) => {
          const open = quote?.cells?.['open'];
          return typeof open === 'number' && Number.isFinite(open) ? open.toFixed(2) : '—';
        },
      });
    } catch {
      dispose = undefined;
    }
    return () => { dispose?.(); stopLocale(); };
  });
}

/**
 * 浏览器半入口。
 * @param ctx - 浏览器插件 context。
 */
export function apply(ctx: ClientCtx): void {
  ensureStyles();
  registerColumns(ctx);
  const slots = slotsOf(ctx);
  if (slots === undefined) return;
  if (mounted.has(slots)) return;
  if (typeof ctx.effect !== 'function') return;
  mounted.add(slots);
  ctx.effect(() => () => { mounted.delete(slots); }, 'tencent:mount-guard');
  const owner = ctx.fiber?.name ?? name;
  injectSlot(ctx, slots, HOME_CARDS_SLOT, CARDS, 'tencent:cards', owner);
  injectSlot(ctx, slots, HOME_CARD_DETAILS_SLOT, DETAILS, 'tencent:card-details', owner);
}
