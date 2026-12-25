/**
 * jsdom / React 测试环境：ResizeObserver 与 Canvas 2D 的轻量替身。
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (typeof globalThis.ResizeObserver === 'undefined') {
  class FakeResizeObserver {
    observe(): void { /* noop */ }
    unobserve(): void { /* noop */ }
    disconnect(): void { /* noop */ }
  }
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
}

if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() => {
    const gradient = { addColorStop(): void { /* noop */ } };
    const context = {
      setTransform(): void {},
      clearRect(): void {},
      createRadialGradient: () => gradient,
      beginPath(): void {},
      arc(): void {},
      roundRect(): void {},
      fill(): void {},
      fillRect(): void {},
      save(): void {},
      restore(): void {},
      clip(): void {},
      closePath(): void {},
      moveTo(): void {},
      lineTo(): void {},
      stroke(): void {},
      strokeText(): void {},
      fillText(): void {},
      measureText: (text: string) => ({ width: text.length * 6 }),
      lineWidth: 1,
      strokeStyle: '',
      fillStyle: '',
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      lineJoin: 'round',
      shadowBlur: 0,
      shadowColor: '',
      globalAlpha: 1,
    };
    return context;
  }) as unknown as typeof HTMLCanvasElement.prototype.getContext;
}
