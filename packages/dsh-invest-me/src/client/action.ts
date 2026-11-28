/**
 * 唯一动作:`me.items.list`。
 *
 * 它只读「我的」的席位账本,回答**有哪些条目、各自什么状态、去处可不可用**。
 * 不打开页面、不执行条目动作 —— 「我的」是导航面。
 *
 * 动作注册在**客户端**(`investActions`):条目与状态只存在于浏览器半的席位账本,
 * 宿主侧无从投影。`class: 'render'` 如实说明「需要一个已就绪的客户端页面」。
 *
 * @module dsh-invest-me/client/action
 */

import type { ActionRegistry, InvestAction } from 'dsh-invest';
import type { InvestNavRegistry, InvestPagesApi } from 'dsh-invest/client/service';
import {
  meTextOf,
  readEntries,
  readMeEntries,
  readMeStatus,
  type MeEntryStatus,
} from '../entries.ts';
import { ME_ACTION_LIST, ME_ITEMS_SLOT } from './constants.ts';
import type { LocaleSource } from './i18n.ts';
import type { ValueStore } from './store.ts';
import type { SlotsLike } from './types.ts';

/** 动作结果里的一条。 */
export interface MeItemActionView {
  readonly id: string;
  readonly title: string;
  readonly status?: MeEntryStatus;
  readonly target:
    | { readonly kind: 'page'; readonly pageKind: string }
    | { readonly kind: 'nav'; readonly navId: string };
  /** 此刻去处是否真的存在(页面 kind 已注册 / 导航页已注册)。 */
  readonly available: boolean;
}

/** 动作结果。 */
export interface MeItemsActionResult {
  readonly items: readonly MeItemActionView[];
  readonly count: number;
  readonly empty: boolean;
  readonly locale?: string;
}

/** 注册依赖。 */
export interface MeActionDeps {
  readonly slots: SlotsLike;
  readonly localeSource: LocaleSource;
  readonly navStore: ValueStore<InvestNavRegistry | undefined>;
  readonly pagesStore: ValueStore<InvestPagesApi | undefined>;
  readonly warn?: (message: string) => void;
}

/** 去处可用性。 */
function availableOf(
  target: MeItemActionView['target'],
  nav: InvestNavRegistry | undefined,
  pages: InvestPagesApi | undefined,
): boolean {
  try {
    if (target.kind === 'nav') return nav?.has(target.navId) === true;
    return pages?.registration(target.pageKind) !== undefined;
  } catch {
    return false;
  }
}

/**
 * 读一次条目视图。
 * @param deps - 席位、语言与两个晚到注册表。
 * @returns 动作结果。
 */
export function readMeItems(deps: MeActionDeps): MeItemsActionResult {
  const entries = readMeEntries(readEntries(deps.slots, ME_ITEMS_SLOT));
  const nav = deps.navStore.getSnapshot();
  const pages = deps.pagesStore.getSnapshot();
  const locale = deps.localeSource.getSnapshot()?.getSnapshot().active;
  const items: MeItemActionView[] = entries.map((entry) => {
    const target = entry.descriptor.target;
    const summary: MeItemActionView['target'] = target.kind === 'nav'
      ? { kind: 'nav', navId: target.navId }
      : { kind: 'page', pageKind: target.pageKind };
    const status = readMeStatus(entry.descriptor.status);
    return {
      id: entry.id,
      title: meTextOf(entry.descriptor.title, entry.id),
      ...(status === undefined ? {} : { status }),
      target: summary,
      available: availableOf(summary, nav, pages),
    };
  });
  return {
    items,
    count: items.length,
    empty: items.length === 0,
    ...(locale === undefined ? {} : { locale }),
  };
}

/**
 * 把唯一动作注册进客户端动作注册表。
 * @param registry - `investActions`。
 * @param deps - 见 {@link MeActionDeps}。
 * @returns 撤销函数。
 */
export function registerMeActions(registry: ActionRegistry, deps: MeActionDeps): () => void {
  const action: InvestAction = {
    name: ME_ACTION_LIST,
    side: 'client',
    class: 'render',
    title: '列出「我的」里的条目与各自状态(导航面,不执行条目动作)',
    args: { type: 'object', properties: {} },
    idempotency: 'pure',
    timeoutMs: 10_000,
    async run() {
      return readMeItems(deps);
    },
  };
  try {
    return registry.register(action);
  } catch (error) {
    deps.warn?.(`${ME_ACTION_LIST} 注册被拒(可能已被注册):${String(error)}`);
    return () => { /* 没注册成功,不需要撤销 */ };
  }
}