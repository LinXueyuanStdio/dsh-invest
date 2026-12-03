/**
 * 图表实时订阅的可见性闸门。
 *
 * 面板收起、页签切走、保活页被隐藏时,`document.visibilityState` 仍然是 `visible`
 * （右侧栏和聊天在同一个窗口里），所以「页面还在不在看」只能按元素判断。
 *
 * 隐藏不是立刻退订:来回切页/收侧栏常在两三秒内回来,退订再订会让每条序列重建
 * 一次上游连接。宽限 {@link LIVE_GRACE_MS} 之后才真退订,回来时重新订阅 ——
 * 期间漏掉的 K 线交给 Vela 自己的 gap-heal(下一次 `onBar` 的缺口触发回填)。
 *
 * @module dsh-invest/client/chart/live-gate
 */

import type { DataProvider } from '@luxalgo/vela';
import type { PanelVisibility } from '../panel-visibility.ts';

/** 隐藏到退订之间的宽限。 */
export const LIVE_GRACE_MS = 30_000;

/** 可见性面（对外只暴露「该不该订阅」与变化通知）。 */
export interface LiveGate {
  isVisible(): boolean;
  /** 订阅;回调只在跨过宽限之后才收到 `false`,恢复可见时立刻收到 `true`。 */
  subscribe(listener: (visible: boolean) => void): () => void;
  /** 撤掉观察与计时器;幂等。 */
  dispose(): void;
}

/** 构造参数。 */
export interface LiveGateOptions {
  /** 宽限;缺省 {@link LIVE_GRACE_MS}。 */
  readonly graceMs?: number;
  /** 计时器（测试可注入）。 */
  readonly schedule?: (fn: () => void, ms: number) => () => void;
}

/**
 * 造一个闸门。
 * @param visibility - 元素可见性面;生命周期交给闸门。
 * @param options - 宽限与计时器。
 * @returns 闸门。
 */
export function createLiveGate(visibility: PanelVisibility, options: LiveGateOptions = {}): LiveGate {
  const schedule = options.schedule ?? ((fn: () => void, ms: number) => {
    const timer = setTimeout(fn, ms);
    return () => { clearTimeout(timer); };
  });
  const graceMs = options.graceMs ?? LIVE_GRACE_MS;
  const listeners = new Set<(visible: boolean) => void>();
  let visible = visibility.isVisible();
  let cancelGrace: (() => void) | undefined;

  const emit = (next: boolean): void => {
    if (next === visible) return;
    visible = next;
    for (const listener of [...listeners]) {
      try {
        listener(next);
      } catch {
        // 一个订阅者抛错不该让其余的停在旧状态上。
      }
    }
  };

  const offVisibility = visibility.subscribe((next) => {
    cancelGrace?.();
    cancelGrace = undefined;
    if (next) {
      emit(true);
      return;
    }
    cancelGrace = schedule(() => {
      cancelGrace = undefined;
      emit(false);
    }, graceMs);
  });

  return {
    isVisible: () => visible,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() {
      cancelGrace?.();
      cancelGrace = undefined;
      offVisibility();
      listeners.clear();
      visibility.dispose();
    },
  };
}

/**
 * 给一个 provider 的实时订阅套上闸门。
 *
 * 暂停 = 调 provider 自己的退订函数:轮询回退与 WS 订阅都收在那一层,这里不必
 * 区分它走的是哪条路。恢复 = 重新订阅一次。
 * @param provider - 原始 provider。
 * @param gate - 可见性闸门。
 * @returns 订阅受闸门控制的 provider;provider 没有 `subscribe` 时原样返回。
 */
export function gateProvider(provider: DataProvider, gate: LiveGate): DataProvider {
  const subscribe = provider.subscribe;
  if (subscribe === undefined) return provider;
  const gated = Object.create(provider) as DataProvider;
  gated.subscribe = (ticker, timeframe, onBar, opts) => {
    let inner: (() => void) | undefined;
    let opened = false;
    let stopped = false;
    const open = (): void => {
      if (stopped || opened) return;
      opened = true;
      inner = subscribe.call(provider, ticker, timeframe, (bar) => {
        if (!stopped) onBar(bar);
      }, opts);
    };
    const close = (): void => {
      if (!opened) return;
      opened = false;
      const off = inner;
      inner = undefined;
      off?.();
    };
    const offGate = gate.subscribe((visible) => {
      if (visible) open();
      else close();
    });
    if (gate.isVisible()) open();
    return () => {
      stopped = true;
      offGate();
      close();
    };
  };
  return gated;
}
