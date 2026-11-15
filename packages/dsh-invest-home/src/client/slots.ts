/**
 * tablist 席位的读取面与声明。
 *
 * 首页是**自己**画 tab 的(原生 tablist + 左右滑动),不经过宿主的 Slot 渲染器;
 * 但「谁能往里加 tab」仍然走宿主的席位系统 —— 下游插件注册的是**席位条目**,
 * 首页读的是**席位账本**。两件事都在这一个文件里,因为它们共享同一份条目形状。
 *
 * ⚠️ 宿主的席位核心要求**先声明后注册**(未声明的席位 `register` 会抛)。首页的
 * 页面不是宿主画的席位,所以声明挂在 `shell.overlay` 的一个空条目上:那个条目
 * 什么都不画,只把 `dsh-invest-home.tabs` 写进它的 `children` 表。这样做的好处是
 * 不新增宿主席位、也不需要核心为首页改任何东西。
 *
 * @module dsh-invest-home/client/slots
 */

import { useCallback, useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import type { InvestHomeTabProps } from './tab.ts';

/** 首页渲染一个 tab 需要的最小形状(都从席位条目的 options 里读)。 */
export interface HomeTab {
  readonly id: string;
  readonly title: string;
  readonly order: number;
  readonly component: ComponentType<InvestHomeTabProps>;
}

/** 席位账本读不出来时用的空数组(同一个引用,避免无意义的重渲染)。 */
const EMPTY: readonly unknown[] = Object.freeze([]);

/** 把未知值收窄成普通对象(数组不算)。 */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** 账本里的 `options.label` 可能是 thunk(跟随语言);两种都要能读。 */
function readLabel(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim() !== '') return value;
  if (typeof value === 'function') {
    try {
      const text = (value as () => unknown)();
      if (typeof text === 'string' && text.trim() !== '') return text;
    } catch {
      /* 标签 thunk 抛错只让标题退回 id */
    }
  }
  return fallback;
}

/**
 * 读一个席位的账本。失败开放:宿主没有 `entries` / 抛错时返回空数组。
 * @param slots - 席位面。
 * @param name - 席位名。
 * @returns 原始条目。
 */
export function readEntries(slots: { entries?(name: string): unknown } | undefined, name: string): readonly unknown[] {
  try {
    const entries = slots?.entries?.(name);
    return Array.isArray(entries) ? entries : EMPTY;
  } catch {
    return EMPTY;
  }
}

/**
 * 把席位条目投影成 tab(丢掉读不出来的,按 order 稳定排序,同 id 先到先得)。
 * @param entries - 席位账本。
 * @returns tab 列表。
 */
export function readTabs(entries: readonly unknown[]): readonly HomeTab[] {
  const seen = new Set<string>();
  const tabs: HomeTab[] = [];
  for (const entry of entries) {
    const record = asRecord(entry);
    const options = asRecord(record?.['options']);
    const id = options?.['id'];
    const component = record?.['component'];
    if (typeof id !== 'string' || id === '' || seen.has(id)) continue;
    if (typeof component !== 'function' && (typeof component !== 'object' || component === null)) continue;
    seen.add(id);
    const order = options?.['order'];
    tabs.push({
      id,
      title: readLabel(options?.['label'], id),
      order: typeof order === 'number' && Number.isFinite(order) ? order : 0,
      component: component as ComponentType<InvestHomeTabProps>,
    });
  }
  // JS 的 sort 稳定:order 相同的两项保留账本顺序。
  return tabs.sort((a, b) => a.order - b.order);
}

/**
 * 订阅某个席位的账本。插件可能在首页挂载**之后**才注册 tab,所以必须跟随变化;
 * 旧宿主没有 `subscribe` 时退化为「读一次」而不是不显示。
 * @param slots - 席位面。
 * @param name - 席位名。
 * @returns 当前条目。
 */
export function useSlotEntries(
  slots: { entries?(name: string): unknown; subscribe?(name: string, listener: () => void): () => void } | undefined,
  name: string,
): readonly unknown[] {
  const read = useCallback(() => readEntries(slots, name), [slots, name]);
  const [entries, setEntries] = useState<readonly unknown[]>(() => read());
  useEffect(() => {
    setEntries(read());
    if (slots?.subscribe === undefined) return undefined;
    try {
      return slots.subscribe(name, () => { setEntries(read()); });
    } catch {
      return undefined;
    }
  }, [slots, name, read]);
  return entries;
}

/**
 * 账本里已经坐着这个 id 吗(二次挂载守卫)。
 *
 * 与核心同一条理由:client-plugin runner 会为每一次注册强制分配新的 shadowing
 * priority,席位自带的同 id 去重跨两次挂载不触发。失败开放 —— 探测失误最多让
 * 条目重复注册,不该让本该注册的不注册。
 * @param slots - 席位面。
 * @param name - 席位名。
 * @param id - 条目的 id。
 * @returns 已经在账本里时为 true。
 */
export function entrySeated(
  slots: { entries?(name: string): unknown } | undefined,
  name: string,
  id: string,
): boolean {
  for (const entry of readEntries(slots, name)) {
    const options = asRecord(asRecord(entry)?.['options']);
    if (options?.['id'] === id || options?.['key'] === id) return true;
  }
  return false;
}
