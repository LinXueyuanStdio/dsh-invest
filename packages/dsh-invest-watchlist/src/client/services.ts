/**
 * 宿主服务的读取与形状再证。
 *
 * 每个函数都只做一件事:把未知值收窄成我们声明过的面,证不过就返回 undefined。
 * 失败开放 —— 一次探测失误只该让某个能力缺席,不该让 tab 消失。
 *
 * @module dsh-invest-watchlist/client/services
 */

import type {
  ClientCtx,
  CommandUiLike,
  CommandsLike,
  ConfigFormsFace,
  LayoutLike,
  LocaleFace,
  NotificationsLike,
  ShortcutsLike,
  SidebarRightTabsLike,
  SlotsLike,
} from './types.ts';
import type { InvestWorkbenchServiceLike } from 'dsh-invest/client/service';

/** 把未知值收窄成普通对象(数组不算)。 */
export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/**
 * 这一页的席位账本里是否已经坐着 `name` 席位上的 `id`。
 *
 * 与核心 `entrySeated` 同一条理由:client-plugin runner 每次注册都分配新的
 * shadowing priority,跨两次挂载时注册表自带的同 id 去重永远不触发。判据读原始
 * 账本(宿主真的会画的条目)。**失败开放**:探测失误只该导致重复注册,不该不注册。
 * @param ctx - 客户端 context。
 * @param name - 席位名。
 * @param id - 注册用的 id 或 key。
 * @returns 已经坐着时为 true。
 */
export function entrySeated(ctx: ClientCtx, name: string, id: string): boolean {
  try {
    const entries = ctx.slots?.entries?.(name);
    if (!Array.isArray(entries)) return false;
    for (const entry of entries) {
      const options = asRecord(asRecord(entry)?.options);
      if (options === null) continue;
      if (options.id === id || options.key === id) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** 取出席位系统并再证形状。 */
export function slotsOf(ctx: ClientCtx): SlotsLike | undefined {
  const slots = ctx.slots;
  if (slots === undefined) return undefined;
  if (typeof slots.inject !== 'function' || typeof slots.register !== 'function') return undefined;
  return slots;
}

/** 右侧栏 tab 注册表。 */
export function sidebarTabsOf(value: unknown): SidebarRightTabsLike | undefined {
  const face = asRecord(value);
  return face !== null && typeof face.register === 'function' ? value as SidebarRightTabsLike : undefined;
}

/** 语言面。 */
export function localeFaceOf(value: unknown): LocaleFace | undefined {
  const face = asRecord(value);
  if (face === null) return undefined;
  if (typeof face.register !== 'function') return undefined;
  if (typeof face.bind !== 'function') return undefined;
  if (typeof face.getSnapshot !== 'function') return undefined;
  if (typeof face.subscribe !== 'function') return undefined;
  return value as LocaleFace;
}

/** `configForms`。 */
export function configFormsFaceOf(value: unknown): ConfigFormsFace | undefined {
  const face = asRecord(value);
  if (face === null) return undefined;
  if (typeof face.get !== 'function' || typeof face.whileServed !== 'function') return undefined;
  return value as ConfigFormsFace;
}

/** `layout`(面板导航)。 */
export function layoutOf(value: unknown): LayoutLike | undefined {
  const face = asRecord(value);
  if (face === null) return undefined;
  if (typeof face.openRightbar !== 'function') return undefined;
  return value as LayoutLike;
}

/** `commands`(host 的人类命令注册表;旧版本可能存在)。 */
export function commandsOf(value: unknown): CommandsLike | undefined {
  const face = asRecord(value);
  return face !== null && typeof face.register === 'function' ? value as CommandsLike : undefined;
}

/** `commandUi`(输入框 `/` 命令)。 */
export function commandUiOf(value: unknown): CommandUiLike | undefined {
  const face = asRecord(value);
  return face !== null && typeof face.register === 'function' ? value as CommandUiLike : undefined;
}

/** `shortcuts`。 */
export function shortcutsOf(value: unknown): ShortcutsLike | undefined {
  const face = asRecord(value);
  return face !== null && typeof face.register === 'function' ? value as ShortcutsLike : undefined;
}

/** `notifications`。 */
export function notificationsOf(value: unknown): NotificationsLike | undefined {
  const face = asRecord(value);
  return face !== null && typeof face.notify === 'function' ? value as NotificationsLike : undefined;
}

/** `ctx.invest`(核心的工作台服务面)。 */
export function investOf(value: unknown): InvestWorkbenchServiceLike | undefined {
  const face = asRecord(value);
  if (face === null) return undefined;
  if (typeof face.registerWindowType !== 'function') return undefined;
  if (typeof face.openWindow !== 'function') return undefined;
  if (typeof face.setActiveInstrument !== 'function') return undefined;
  if (!Array.isArray(face.features)) return undefined;
  return value as InvestWorkbenchServiceLike;
}
