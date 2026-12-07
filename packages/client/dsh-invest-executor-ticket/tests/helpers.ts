import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ActionView } from 'dsh-invest-executor-api';

export function actionView(overrides: Partial<ActionView> = {}): ActionView {
  return {
    actionId: 'act-1', name: 'order.place', owner: 'executor', inputSchema: { type: 'object' }, riskClass: 'write',
    target: { kind: 'executor', executorId: 'paper:binance:linear-usdt', accountId: 'a-perp' },
    executorId: 'paper:binance:linear-usdt', accountId: 'a-perp',
    available: true, kind: 'perp', pluginId: 'binance', mode: 'paper',
    capabilities: { instruments: [{ symbol: 'BTCUSDT', label: 'BTC 永续' }] },
    ...overrides,
  };
}

export function mount(element: ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let root: Root | undefined;
  act(() => { root = createRoot(container); root.render(element); });
  return {
    container,
    text: () => container.textContent ?? '',
    query: (selector: string) => container.querySelector(selector),
    rerender(next: ReactElement) { act(() => root?.render(next)); },
    unmount() { act(() => root?.unmount()); container.remove(); },
  };
}
