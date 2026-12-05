/**
 * home-search 页面:嵌入核心通用 symbol search 的 panel 模式,选中后打开详情并退栈。
 *
 * 目录走真实 HTTP 端口,只替身 fetch;不复制面板内部的状态机。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { createSymbolSearchPage } from '../../../src/client/pages/symbol-search-page.tsx';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;
let originalFetch: typeof globalThis.fetch | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  if (originalFetch !== undefined) {
    globalThis.fetch = originalFetch;
    originalFetch = undefined;
  }
  vi.restoreAllMocks();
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

/** 目录端点替身:一个源、一行标的、索引可用。 */
function stubCatalog(): void {
  originalFetch = globalThis.fetch;
  globalThis.fetch = vi.fn(async (input: string) => {
    const url = String(input);
    if (url.includes('/dsh-invest/sources')) {
      return jsonResponse({
        sources: [{
          id: 'tencent',
          label: { zh: '腾讯', en: 'Tencent' },
          assetClass: 'equity',
          venue: { capabilities: { enumerate: true } },
        }],
      });
    }
    if (url.includes('/dsh-invest/catalog/status')) {
      return jsonResponse({ index: { available: true, rows: 1 }, warming: warming(false) });
    }
    if (url.includes('/dsh-invest/catalog/warm')) {
      return jsonResponse({ warming: warming(false) });
    }
    if (url.includes('/dsh-invest/catalog/search')) {
      return jsonResponse({
        q: '',
        rows: [{
          venue: 'tencent',
          ticker: '600519',
          name: '贵州茅台',
          assetClass: 'equity',
        }],
        total: 1,
        limit: 500,
      });
    }
    return jsonResponse({ symbols: [] });
  }) as unknown as typeof globalThis.fetch;
}

/** 预热状态。 */
function warming(running: boolean): Record<string, unknown> {
  return { running, total: 0, done: 0, failed: 0, pending: 0, active: 0 };
}

/** 等一个条件落定(最多 1s)。 */
async function waitFor(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (check()) return;
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('等待条件超时');
}

describe('home-search 页面', () => {
  it('面板嵌在页面里;点交易所后打开详情并退栈', async () => {
    stubCatalog();
    const back = vi.fn();
    const openInstrument = vi.fn(() => true);
    const Page = createSymbolSearchPage({ openInstrument });
    mounted = mount(createElement(Page, {
      params: {},
      back,
      t: (key: string) => key,
      locale: 'en',
    }));

    await waitFor(() => document.querySelector('[data-instrument-id="tencent:600519"]') !== null);
    expect(document.querySelector('.dsh-invest-watchlist-adddialog.is-panel')).not.toBeNull();
    // 搜索框在页头:没有独立标题,左侧是返回键。
    expect(document.querySelector('.dsh-invest-page-header')).toBeNull();
    expect(document.querySelector('button[aria-label="pageStack.back"]')).not.toBeNull();
    // 单选模式不画多选控件/底栏。
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
    expect(document.querySelector('[data-testid="batch-submit"]')).toBeNull();
    expect(document.querySelector('[data-testid="batch-manual-input"]')).toBeNull();

    await flush(() => {
      (document.querySelector('[data-instrument-id="tencent:600519"]') as HTMLElement).click();
    });
    expect(openInstrument).toHaveBeenCalledWith({ instrumentId: 'tencent:600519', venue: 'tencent', ticker: '600519' }, undefined, '贵州茅台');
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('面板模式不抢 Esc:由页面栈退栈', async () => {
    stubCatalog();
    const back = vi.fn();
    const Page = createSymbolSearchPage({ openInstrument: () => true });
    mounted = mount(createElement(Page, {
      params: {},
      back,
      t: (key: string) => key,
      locale: 'en',
    }));
    await waitFor(() => document.querySelector('[data-instrument-id="tencent:600519"]') !== null);
    await flush(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(back).not.toHaveBeenCalled();
  });
});
