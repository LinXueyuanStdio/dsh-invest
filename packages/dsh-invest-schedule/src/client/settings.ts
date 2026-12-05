/**
 * 浏览器半的宿主页偏好（`hostPage`）。
 *
 * 真源是 host 半的 `Config`（`src/config.ts`），经 `ctx.configForms` 的
 * `dsh-invest-schedule` 命名空间读写。旧版只写 localStorage，后台投递读不到；
 * 现在 Host 能读到同一份值。
 *
 * 读不到时**不画假值**：状态是 `loading` / `unavailable`，页面只说「偏好不可用」，
 * 并把开关禁用，而不是把默认值画成「当前设置」。
 *
 * @module dsh-invest-schedule/client/settings
 */

import { useSyncExternalStore } from 'react';
import { asRecord } from './services.ts';
import type { SettingsScopeLike } from './types.ts';

/** 默认值；与 host `DEFAULT_HOST_PAGE` 一致。 */
export const DEFAULT_HOST_PAGE = true;

/** 界面读到的偏好快照。 */
export interface HostPageSettings {
  readonly hostPage: boolean;
  readonly status: 'loading' | 'ready' | 'unavailable';
  readonly writable: boolean;
  /** 命名空间未被服务时的说明。 */
  readonly error?: string;
}

/** 偏好 store。 */
export interface HostPageSettingsStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): HostPageSettings;
  attach(scope: SettingsScopeLike): () => void;
  setHostPage(value: boolean): Promise<void>;
  /** 订阅不到时明确说明，而不是静默停在默认值。 */
  markUnavailable(message: string): void;
}

/** 从任意快照里读 hostPage。 */
function hostPageOf(value: unknown): boolean | undefined {
  const record = asRecord(value);
  return typeof record?.['hostPage'] === 'boolean' ? record['hostPage'] : undefined;
}

/** 造一个 store。 */
export function createHostPageSettings(): HostPageSettingsStore {
  let state: HostPageSettings = { hostPage: DEFAULT_HOST_PAGE, status: 'loading', writable: false };
  let scope: SettingsScopeLike | undefined;
  const listeners = new Set<() => void>();

  const publish = (next: HostPageSettings): void => {
    if (next.hostPage === state.hostPage && next.status === state.status
      && next.writable === state.writable && next.error === state.error) return;
    state = next;
    for (const listener of listeners) listener();
  };

  const sync = (bound: SettingsScopeLike): void => {
    try {
      const snapshot = bound.getSnapshot();
      const status = snapshot.status === 'ready' || snapshot.status === 'unavailable'
        ? snapshot.status
        : 'loading';
      const value = hostPageOf(snapshot.value);
      publish({
        hostPage: value ?? state.hostPage,
        status,
        writable: snapshot.writable === true,
        ...(status === 'unavailable' ? { error: '宿主没有提供这个插件的配置命名空间' } : {}),
      });
    } catch {
      /* 敌意快照：保留当前状态，不让它抛进渲染路径 */
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => state,
    attach(bound) {
      scope = bound;
      sync(bound);
      const unsubscribe = bound.subscribe(() => { sync(bound); });
      return () => {
        unsubscribe();
        if (scope === bound) scope = undefined;
      };
    },
    async setHostPage(value) {
      publish({ ...state, hostPage: value });
      const bound = scope;
      if (bound === undefined) return;
      try {
        await bound.set('hostPage', value);
      } catch {
        sync(bound);
      }
    },
    markUnavailable(message) {
      publish({ ...state, status: 'unavailable', writable: false, error: message });
    },
  };
}

/** React 订阅。 */
export function useHostPageSettings(store: HostPageSettingsStore): HostPageSettings {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
