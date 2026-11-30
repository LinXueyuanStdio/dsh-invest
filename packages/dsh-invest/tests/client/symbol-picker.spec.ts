import { afterEach, expect, it, vi } from 'vitest';
import { openSymbolPicker } from '../../src/client/symbol-picker.ts';
import { installCatalogEventPort } from '../../src/client/catalog-events.ts';

afterEach(() => {
  document.body.replaceChildren();
  try { localStorage.removeItem('dsh-invest:symbol-search:recent:v1'); } catch { /* jsdom 无 storage */ }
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

it('marks the current instrument and still commits the bare ticker', async () => {
  const picked = openSymbolPicker({
    venue: 'binance',
    current: 'BTC/USDT',
    kind: 'perp',
    t: (key) => key,
    fetch: fetchOf([{ ticker: 'BTC/USDT' }, { ticker: 'ETH/USDT' }]),
  });
  await waitForRows();
  const current = document.querySelector('[data-current="1"]') as HTMLElement;
  expect(current.getAttribute('data-ticker')).toBe('BTC/USDT');
  expect(current.querySelector('.dsh-invest-symbol-search-badge')!.textContent).toBe('binance');
  (document.querySelectorAll('.dsh-invest-symbol-search-row')[1] as HTMLElement).click();
  await expect(picked).resolves.toBe('ETH/USDT');
});

it('shows a retryable error instead of an empty catalog when both reads fail', async () => {
  let calls = 0;
  const doFetch = vi.fn(async () => {
    calls += 1;
    if (calls <= 2) throw new Error('offline');
    return { ok: true, json: async () => ({ rows: [{ ticker: 'BTC/USDT' }] }) };
  }) as unknown as typeof fetch;
  const picked = openSymbolPicker({ venue: 'binance', kind: 'spot', t: (key) => key, fetch: doFetch });
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (document.querySelector('.dsh-invest-symbol-search-retry') !== null) break;
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  }
  expect(document.querySelector('.dsh-invest-symbol-search-empty')!.textContent).toBe('symbolSearch.error');
  (document.querySelector('.dsh-invest-symbol-search-retry') as HTMLButtonElement).click();
  await waitForRows();
  expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(1);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await expect(picked).resolves.toBeUndefined();
});

it('页式目录不再截断在前 2000 行：第 4000 行也能搜到', async () => {
  const all = Array.from({ length: 5_000 }, (_, index) => ({ ticker: `T${String(index).padStart(4, '0')}` }));
  const doFetch = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://dsh-invest.local');
    const offset = Number(url.searchParams.get('offset') ?? 0);
    return {
      ok: true,
      json: async () => ({ rows: all.slice(offset, offset + 2_000), total: all.length }),
    };
  }) as unknown as typeof fetch;
  const picked = openSymbolPicker({ venue: 'binance', kind: 'spot', t: (key) => key, fetch: doFetch });
  await waitForRows();
  const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
  input.value = 'T4000';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise((resolve) => { setTimeout(resolve, 30); });
  expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(1);
  expect(document.querySelector('.dsh-invest-symbol-search-row')!.getAttribute('data-ticker')).toBe('T4000');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await expect(picked).resolves.toBeUndefined();
});

it('索引预热中显示提示，关闭时停掉轮询', async () => {
  const doFetch = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://dsh-invest.local');
    if (url.pathname.endsWith('/catalog/status')) {
      return { ok: true, json: async () => ({ warming: { running: false, done: 2, total: 2 } }) };
    }
    return {
      ok: true,
      json: async () => ({
        rows: [{ ticker: 'BTC/USDT' }],
        total: 1,
        warming: { running: true, done: 1, total: 2 },
      }),
    };
  }) as unknown as typeof fetch;
  const picked = openSymbolPicker({ venue: 'binance', kind: 'spot', t: (key) => key, fetch: doFetch });
  await waitForRows();
  const notice = document.querySelector('.dsh-invest-symbol-search-notice') as HTMLElement;
  expect(notice.textContent).toBe('symbolSearch.indexing');
  expect(notice.hidden).toBe(false);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await expect(picked).resolves.toBeUndefined();
});

it('预热完成后自动补全并隐藏提示', async () => {
  let warmed = false;
  const doFetch = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://dsh-invest.local');
    if (url.pathname.endsWith('/catalog/status')) {
      return { ok: true, json: async () => ({ warming: { running: !warmed, done: 2, total: 2 } }) };
    }
    return {
      ok: true,
      json: async () => ({
        rows: warmed ? [{ ticker: 'BTC/USDT' }, { ticker: 'ETH/USDT' }] : [{ ticker: 'BTC/USDT' }],
        total: warmed ? 2 : 1,
        warming: { running: !warmed, done: warmed ? 2 : 1, total: 2 },
      }),
    };
  }) as unknown as typeof fetch;
  const listeners = new Set<(event: unknown) => void>();
  const removePort = installCatalogEventPort({
    subscribe(_slot, listener) {
      listeners.add(listener as (event: unknown) => void);
      return () => listeners.delete(listener as (event: unknown) => void);
    },
  });
  const picked = openSymbolPicker({ venue: 'binance', kind: 'spot', t: (key) => key, fetch: doFetch });
  await waitForRows();
  expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(1);
  expect((document.querySelector('.dsh-invest-symbol-search-notice') as HTMLElement).hidden).toBe(false);
  warmed = true;
  for (const listener of listeners) listener({ type: 'revision', revision: 2 });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (document.querySelectorAll('.dsh-invest-symbol-search-row').length === 2) break;
    await new Promise((resolve) => { setTimeout(resolve, 50); });
  }
  expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(2);
  expect((document.querySelector('.dsh-invest-symbol-search-notice') as HTMLElement).hidden).toBe(true);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await expect(picked).resolves.toBeUndefined();
  removePort();
});
