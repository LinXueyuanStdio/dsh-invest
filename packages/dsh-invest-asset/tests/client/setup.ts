/**
 * jsdom 与 React 的测试环境准备。
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (typeof Element !== 'undefined' && typeof Element.prototype.scrollIntoView !== 'function') {
  Element.prototype.scrollIntoView = function scrollIntoView(): void {
    /* jsdom 没有布局 */
  };
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  class FakeResizeObserver {
    observe(): void { /* noop */ }
    unobserve(): void { /* noop */ }
    disconnect(): void { /* noop */ }
  }
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
}

if (typeof globalThis.AbortSignal !== 'undefined' && typeof AbortSignal.timeout !== 'function') {
  (AbortSignal as unknown as { timeout(ms: number): AbortSignal }).timeout = () => new AbortController().signal;
}

/*
 * 这个 jsdom 环境里 `localStorage` 是个没有方法的空对象。资产页的缓存按
 * localStorage 的 Storage 面写,所以补一个内存实现;真实浏览器不需要它。
 */
if (typeof (globalThis as { localStorage?: { clear?: unknown } }).localStorage?.clear !== 'function') {
  const entries = new Map<string, string>();
  const storage = {
    get length() { return entries.size; },
    clear() { entries.clear(); },
    getItem(key: string) { return entries.get(String(key)) ?? null; },
    key(index: number) { return [...entries.keys()][index] ?? null; },
    removeItem(key: string) { entries.delete(String(key)); },
    setItem(key: string, value: string) { entries.set(String(key), String(value)); },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
}
