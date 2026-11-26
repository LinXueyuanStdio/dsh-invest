(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * jsdom 缺少的浏览器能力：Ark 的 popper / 拖拽会探测它们。
 * 只补到「不抛错」，不对布局做任何断言。
 */

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe(): void { /* jsdom 无布局 */ }
    unobserve(): void { /* jsdom 无布局 */ }
    disconnect(): void { /* jsdom 无布局 */ }
  } as unknown as typeof ResizeObserver;
}

if (typeof globalThis.IntersectionObserver === 'undefined') {
  globalThis.IntersectionObserver = class {
    readonly root = null;
    readonly rootMargin = '';
    readonly thresholds: readonly number[] = [];
    observe(): void { /* jsdom 无视口 */ }
    unobserve(): void { /* jsdom 无视口 */ }
    disconnect(): void { /* jsdom 无视口 */ }
    takeRecords(): [] { return []; }
  } as unknown as typeof IntersectionObserver;
}

if (typeof window.matchMedia === 'undefined') {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => { /* deprecated no-op */ },
    removeListener: () => { /* deprecated no-op */ },
    addEventListener: () => { /* no-op */ },
    removeEventListener: () => { /* no-op */ },
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

if (typeof Element.prototype.scrollIntoView === 'undefined') {
  Element.prototype.scrollIntoView = function scrollIntoView(): void { /* jsdom 无布局 */ };
}

if (typeof Element.prototype.scrollTo === 'undefined') {
  Element.prototype.scrollTo = function scrollTo(): void { /* jsdom 无布局 */ };
}

if (typeof globalThis.PointerEvent === 'undefined') {
  globalThis.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
}
