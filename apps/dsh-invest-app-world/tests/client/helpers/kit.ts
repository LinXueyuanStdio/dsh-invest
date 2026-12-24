/**
 * 挂载 React 的测试工具。
 */
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

export interface Mounted {
  readonly container: HTMLElement;
  unmount(): void;
  text(): string;
  query(selector: string): Element | null;
  queryAll(selector: string): Element[];
  rerender(element: ReactElement): void;
}

export function mount(element: ReactElement): Mounted {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let root: Root | undefined;
  act(() => {
    root = createRoot(container);
    root.render(element);
  });
  return {
    container,
    unmount() {
      act(() => { root?.unmount(); });
      container.remove();
    },
    text: () => container.textContent ?? '',
    query: (selector) => container.querySelector(selector),
    queryAll: (selector) => [...container.querySelectorAll(selector)],
    rerender(next) {
      act(() => { root?.render(next); });
    },
  };
}

export async function flush(fn: () => void | Promise<void> = () => undefined): Promise<void> {
  await act(async () => { await fn(); });
}

export async function settle(): Promise<void> {
  await flush();
  await flush();
}

/** React 受控输入：绕过 value tracker 写值，再发 input 事件。 */
export function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
