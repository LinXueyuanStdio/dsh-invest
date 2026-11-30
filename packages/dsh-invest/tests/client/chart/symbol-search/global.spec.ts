/**
 * 全市场标的搜索:wire 翻页、弹窗/面板两态、选中提交与缓存。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGlobalSymbolSearch,
  prefetchGlobalSymbolCatalog,
} from '../../../../src/client/global-symbol-search.ts';
import { readAllCatalog } from '../../../../src/client/chart/symbol-search/catalog.ts';
import type { SymbolSearchHandle } from '../../../../src/client/chart/symbol-search/dialog.ts';

const t = (key: string): string => key;
const rows = [
  { ticker: 'BTCUSDT', provider: 'binance', description: 'Bitcoin', type: 'crypto' },
  { ticker: '600519', provider: 'tencent', description: '贵州茅台', type: 'stock' },
];

let open: SymbolSearchHandle | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  open?.destroy();
  open = undefined;
  document.body.replaceChildren();
});

/** 一个假 JSON 响应。 */
function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

describe('全市场目录', () => {
  it('按 cursor 翻完,再去重交给弹窗', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('cursor=next')) {
        return jsonResponse({ rows: [{ venue: 'tencent', ticker: '600519', name: '贵州茅台', assetClass: 'equity' }], total: 2 });
      }
      return jsonResponse({
        rows: [
          { venue: 'binance', ticker: 'BTCUSDT', name: 'Bitcoin', assetClass: 'crypto', price: 100 },
          { venue: 'tencent', ticker: '600519', name: '贵州茅台', assetClass: 'equity' },
        ],
        total: 3,
        nextCursor: 'next',
      });
    });
    const snapshot = await readAllCatalog({ fetch: fetch as unknown as typeof globalThis.fetch, limit: 2000 });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(snapshot.rows).toHaveLength(3);
  });

  it('失败时抛错,交给调用方画重试', async () => {
    const fetch = vi.fn(async () => jsonResponse({}, 503));
    await expect(readAllCatalog({ fetch: fetch as unknown as typeof globalThis.fetch }))
      .rejects.toThrow(/503/);
  });
});

describe('全市场标的搜索', () => {
  it('弹窗模式:行来自目录,选中提交 venue:ticker 并关闭', async () => {
    const onSelect = vi.fn();
    open = createGlobalSymbolSearch({
      t: () => t,
      onSelect,
      load: async () => ({ rows }),
    });
    open.open();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const card = document.querySelector('.dsh-invest-symbol-search-card')!;
    expect(card.getAttribute('role')).toBe('dialog');
    const rowsNodes = [...document.querySelectorAll('.dsh-invest-symbol-search-row')];
    expect(rowsNodes.length).toBeGreaterThan(0);
    (rowsNodes.find((node) => node.textContent?.includes('BTCUSDT')) as HTMLElement).click();
    expect(onSelect).toHaveBeenCalledWith('binance:BTCUSDT');
    expect(open.isOpen).toBe(false);
  });

  it('面板模式:挂在 host 里、没有弹窗外壳、不抢 Esc', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const changes: boolean[] = [];
    open = createGlobalSymbolSearch({
      t: () => t,
      onSelect: () => {},
      mode: 'panel',
      host,
      onOpenChange: (value) => { changes.push(value); },
      load: async () => ({ rows }),
    });
    open.open();
    const layer = host.querySelector('.dsh-invest-symbol-search-layer')!;
    expect(layer.classList.contains('is-panel')).toBe(true);
    expect(layer.getAttribute('role')).toBe('search');
    const card = layer.querySelector('.dsh-invest-symbol-search-card')!;
    expect(card.getAttribute('role')).toBeNull();
    expect(card.querySelector('.dsh-invest-symbol-search-head')).toBeNull();
    // 没有 document 级 Esc 监听:由页面栈退栈。
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(open.isOpen).toBe(true);
    expect(changes).toEqual([true]);
  });

  it('同一句柄重复打开只加载一次目录(缓存)', async () => {
    const load = vi.fn(async () => ({ rows }));
    open = createGlobalSymbolSearch({ t: () => t, onSelect: () => {}, load });
    open.open();
    await Promise.resolve();
    open.close();
    open.open();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('预取与首次打开共用同一份缓存', async () => {
    const fetch = vi.fn(async () => jsonResponse({
      rows: [{ venue: 'tencent', ticker: '600519', name: '贵州茅台', assetClass: 'equity' }],
      total: 1,
    }));
    const doFetch = fetch as unknown as typeof globalThis.fetch;
    prefetchGlobalSymbolCatalog({ fetch: doFetch });
    await new Promise((resolve) => setTimeout(resolve, 0));
    open = createGlobalSymbolSearch({ t: () => t, onSelect: () => {}, fetch: doFetch });
    open.open();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.dsh-invest-symbol-search-row')?.textContent).toContain('600519');
  });

  it('目录读取失败且没有旧行时画错误态', async () => {
    open = createGlobalSymbolSearch({
      t: () => t,
      onSelect: () => {},
      load: async () => { throw new Error('catalog down'); },
    });
    open.open();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector('.dsh-invest-symbol-search-empty')?.textContent).toBe('symbolSearch.error');
  });
});
