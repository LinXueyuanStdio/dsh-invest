/**
 * 时间轴标记的 api。
 *
 * Vela 的 `chart.marks` 在换标的/周期时会被清空，所以插件的标记由核心**记住**
 * 并在换市场后重铺。标记不持久化（刷新即失），这是 Vela 自己的口径。
 *
 * @module dsh-invest/client/chart/contributions/marks
 */

import { describeError } from '../../../shared/errors.ts';
import type { MarksApi } from '../../../shared/chart-contributions/types.ts';

/** 核心侧的落地口：把一份标记铺到当前活动 cell。 */
export interface MarksStore {
  apply(marks: readonly unknown[]): void;
  defineGroup(group: unknown): void;
}

/** 带重铺能力的标记 api（`reapply` 只给核心用）。 */
export interface MarksHandle extends MarksApi {
  reapply(): void;
}

/**
 * 造一个 `MarksApi`。
 * @param store - 落地口。
 * @param warn - 诊断出口。
 * @returns 标记 api（内部记住最新一份）。
 */
export function createMarksApi(store: MarksStore, warn: (message: string) => void): MarksHandle {
  let latest: readonly unknown[] = [];
  const apply = (next: readonly unknown[]): void => {
    latest = [...next];
    try {
      store.apply(latest);
    } catch (error) {
      warn(`标记: ${describeError(error)}`);
    }
  };
  return {
    add(mark) { apply([...latest, mark]); },
    set(marks) { apply(marks); },
    remove(id) {
      apply(latest.filter((mark) => {
        const candidate = typeof mark === 'object' && mark !== null ? mark as { id?: unknown } : {};
        return candidate.id !== id;
      }));
    },
    clear() { apply([]); },
    defineGroup(group) {
      try {
        store.defineGroup(group);
      } catch (error) {
        warn(`标记分组: ${describeError(error)}`);
      }
    },
    reapply() {
      try {
        store.apply(latest);
      } catch (error) {
        warn(`标记重铺: ${describeError(error)}`);
      }
    },
  };
}
