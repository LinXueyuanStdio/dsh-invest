import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import {
  QUOTE_SCHEME_ATTRIBUTE, quoteColorsOf, quoteColorSource, useQuoteColors,
} from '../src/quote-colors.ts';

afterEach(() => { vi.restoreAllMocks(); });

it('优先读服务，切换来源时退订，旧核心观察标记直到卸载', async () => {
  const host = document.createElement('div');
  const element = document.createElement('div');
  const root = createRoot(host);
  const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
  const off = vi.fn();
  const source = { getSnapshot: () => quoteColorsOf('intl'), subscribe: () => off };
  function View({ service }: { service?: unknown }) {
    const colors = useQuoteColors(quoteColorSource(service), element);
    return <span>{colors.up}</span>;
  }
  try {
    element.setAttribute(QUOTE_SCHEME_ATTRIBUTE, 'cn');
    act(() => root.render(<View service={source} />));
    expect(host.textContent).toBe(quoteColorsOf('intl').up);
    act(() => root.render(<View service={{ getSnapshot: source.getSnapshot }} />));
    expect(off).toHaveBeenCalledTimes(1);
    expect(host.textContent).toBe(quoteColorsOf('cn').up);
    await act(async () => element.setAttribute(QUOTE_SCHEME_ATTRIBUTE, 'intl'));
    expect(host.textContent).toBe(quoteColorsOf('intl').up);
    await act(async () => element.removeAttribute(QUOTE_SCHEME_ATTRIBUTE));
    expect(host.textContent).toBe(quoteColorsOf('cn').up);
  } finally {
    act(() => root.unmount());
  }
  expect(disconnect).toHaveBeenCalledTimes(1);
});
