import { describe, expect, test, vi } from 'vitest';
import { act } from 'react';
import { StockDetailPanel, type DetailTabStore, type StockDetailChart } from '../../src/client/components/stock-detail-panel.tsx';
import { mountStockDetailPanel } from '../../src/client/chart/stock-detail-panel.ts';
import type { DetailApi } from '../../src/client/detail-api.ts';
import { flush, mount } from './helpers/kit.ts';

function fakeApi(): DetailApi {
  return {
    news: vi.fn(async () => new Promise<never>(() => {})),
    profile: vi.fn(async () => new Promise<never>(() => {})),
    depth: vi.fn(async () => new Promise<never>(() => {})),
  };
}

function fakeChart(symbol = 'TENCENT.HOST:600519'): StockDetailChart {
  return {
    symbol,
    on: vi.fn(() => () => {}),
    renderer: {
      get: (key: string) => (key === 'upColor' ? '#0ecb81' : '#f6465d'),
      onConfigChanged: vi.fn(() => () => {}),
    },
  };
}

function fakeTabStore(initial?: 'news' | 'profile' | 'depth'): DetailTabStore {
  return {
    read: vi.fn(async () => initial),
    write: vi.fn(async () => {}),
  };
}

function renderPanel(props: {
  chart?: StockDetailChart;
  tabStore?: DetailTabStore;
  headerSlot?: HTMLElement;
}) {
  const headerSlot = props.headerSlot ?? document.createElement('div');
  if (props.headerSlot === undefined) document.body.append(headerSlot);
  const view = mount(
    <StockDetailPanel
      chart={props.chart ?? fakeChart()}
      locale="zh"
      api={fakeApi()}
      tabStore={props.tabStore ?? fakeTabStore()}
      headerSlot={headerSlot}
    />,
  );
  return { view, headerSlot };
}

describe('StockDetailPanel shell', () => {
  test('三个 tab、默认资讯、testid 与标的解析', async () => {
    const { view, headerSlot } = renderPanel({});
    await flush(async () => {});
    const root = view.query('[data-testid="stock-detail-panel"]');
    expect(root).not.toBeNull();
    expect(root?.getAttribute('data-venue')).toBe('tencent');
    expect(root?.getAttribute('data-ticker')).toBe('600519');
    expect(root?.getAttribute('data-tab')).toBe('news');
    expect([...headerSlot.querySelectorAll('[role="tab"]')].map((one) => one.textContent)).toEqual(['资讯', '简况', '盘口']);
    expect(view.query('[data-testid="stock-detail-source"]')?.textContent).toBe('—');
    expect(view.query('[data-testid="stock-detail-updated"]')).not.toBeNull();
    expect(view.query('[data-testid="stock-detail-refresh"]')).not.toBeNull();
    expect(view.query('[data-testid="stock-detail-loading"]')).not.toBeNull();
    view.unmount();
    document.body.replaceChildren();
  });

  test('tabStore 读到 profile 就开在简况；写失败不抛', async () => {
    const tabStore: DetailTabStore = {
      read: vi.fn(async () => 'profile' as const),
      write: vi.fn(async () => { throw new Error('cas'); }),
    };
    const { view, headerSlot } = renderPanel({ tabStore });
    await flush(async () => {});
    expect(view.query('[data-testid="stock-detail-panel"]')?.getAttribute('data-tab')).toBe('profile');
    await flush(async () => {
      (headerSlot.querySelector('[data-testid="stock-detail-tab-depth"]') as HTMLButtonElement).click();
    });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 260)); });
    expect(view.query('[data-testid="stock-detail-panel"]')?.getAttribute('data-tab')).toBe('depth');
    expect(tabStore.write).toHaveBeenCalledWith('depth');
    view.unmount();
    document.body.replaceChildren();
  });

  test('方向键切换 tab', async () => {
    const { view, headerSlot } = renderPanel({});
    await flush(async () => {});
    const list = headerSlot.querySelector('[role="tablist"]') as HTMLElement;
    await flush(async () => {
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(view.query('[data-testid="stock-detail-panel"]')?.getAttribute('data-tab')).toBe('profile');
    view.unmount();
    document.body.replaceChildren();
  });
});

describe('mountStockDetailPanel', () => {
  test('清空标题、接管 body、portal tab，destroy 还原', async () => {
    const panel = document.createElement('div');
    panel.className = 'vela-panel';
    const body = document.createElement('div');
    body.className = 'vela-panel-body';
    panel.append(body);
    document.body.append(panel);
    const headerSlot = document.createElement('div');
    panel.append(headerSlot);
    const setTitle = vi.fn();
    let handle!: ReturnType<typeof mountStockDetailPanel>;
    act(() => {
      handle = mountStockDetailPanel({
        chart: fakeChart(),
        body,
        header: { slot: headerSlot, setTitle },
        locale: 'zh',
        api: fakeApi(),
        tabStore: fakeTabStore(),
      });
    });
    await flush(async () => {});
    expect(setTitle).toHaveBeenCalledWith('');
    expect(body.style.padding).toBe('0px');
    expect(body.style.overflow).toBe('hidden');
    expect(panel.classList.contains('dsh-invest-stock-detail-panel')).toBe(true);
    expect(body.querySelector('[data-testid="stock-detail-panel"]')).not.toBeNull();
    expect(headerSlot.querySelector('[data-testid="stock-detail-tab-news"]')).not.toBeNull();
    act(() => { handle.destroy(); });
    expect(panel.classList.contains('dsh-invest-stock-detail-panel')).toBe(false);
    expect(body.style.padding).toBe('');
    expect(body.style.overflow).toBe('');
    document.body.replaceChildren();
  });
});
