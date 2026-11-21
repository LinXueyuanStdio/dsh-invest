import { afterEach, expect, it, vi } from 'vitest';
import { openSymbolPicker } from '../../src/client/symbol-picker.ts';

afterEach(() => {
  document.body.replaceChildren();
});

function fetchOf(rows: readonly Record<string, unknown>[]): typeof fetch {
  return vi.fn(async () => ({
    ok: true,
    json: async () => ({ rows }),
  })) as unknown as typeof fetch;
}

async function waitForRows(): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (document.querySelectorAll('.dsh-invest-symbol-search-row').length > 0) return;
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  }
}

it('scopes the catalog to the given market and resolves the picked ticker', async () => {
  const doFetch = fetchOf([
    { ticker: 'BTC/USDT', description: 'BTC / USDT' },
    { ticker: 'ETH/USDT', description: 'ETH / USDT' },
  ]);
  const picked = openSymbolPicker({
    venue: 'binance',
    current: 'BTC/USDT',
    kind: 'perp',
    t: (key) => key,
    fetch: doFetch,
  });
  await waitForRows();
  const urls = (doFetch as unknown as { mock: { calls: [string][] } }).mock.calls.map(([input]) => input);
  expect(urls[0]).toContain('/dsh-invest/catalog/search?');
  expect(urls[0]).toContain('venues=binance');
  expect(urls[0]).toContain('limit=2000');

  const rows = [...document.querySelectorAll<HTMLElement>('.dsh-invest-symbol-search-row')];
  expect(rows).toHaveLength(2);
  rows.find((row) => row.textContent?.includes('ETH/USDT'))?.click();
  await expect(picked).resolves.toBe('ETH/USDT');
  expect(document.querySelector('.dsh-invest-symbol-search-layer')).toBeNull();
});

it('resolves undefined when the dialog is cancelled with Escape', async () => {
  const picked = openSymbolPicker({
    venue: 'binance',
    kind: 'spot',
    t: (key) => key,
    fetch: fetchOf([{ ticker: 'BTC/USDT' }]),
  });
  await waitForRows();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await expect(picked).resolves.toBeUndefined();
  expect(document.querySelector('.dsh-invest-symbol-search-layer')).toBeNull();
});
