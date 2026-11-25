import { describe, expect, test, vi } from 'vitest';
import { act } from 'react';
import { StockDetailPanel, type DetailTabStore, type StockDetailChart } from '../../src/client/components/stock-detail-panel.tsx';
import { mountStockDetailPanel } from '../../src/client/chart/stock-detail-panel.ts';
import type { DetailApi } from '../../src/client/detail-api.ts';
import type { DetailStream } from '../../src/client/detail-stream.ts';
import type { ProfileSection } from '../../src/shared/detail.ts';
import { flush, mount } from './helpers/kit.ts';
import { setCurrentInvestService } from '../../src/client/invest/current.ts';
import type { InstrumentDetailFace, InstrumentDetailInstance } from '../../src/client/instrument/types.ts';

function fakeApi(): DetailApi {
  return {
    news: vi.fn(async () => new Promise<never>(() => {})),
    announcements: vi.fn(async () => new Promise<never>(() => {})),
    profile: vi.fn(async () => new Promise<never>(() => {})),
    depth: vi.fn(async () => new Promise<never>(() => {})),
  };
}

function fakeChart(symbol = 'TENCENT:600519'): StockDetailChart {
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

describe('StockDetailPanel 跟随标的', () => {
  test('切标：旧标的的 section 订阅被显式退掉，新标的重新订阅', async () => {
    const stops: string[] = [];
    const subscribed: string[] = [];
    const stream: DetailStream = {
      subscribe(query, _onSnapshot) {
        const key = `${query.venue}:${query.ticker}#${query.section}`;
        subscribed.push(key);
        return () => { stops.push(key); };
      },
      onStatus: () => () => {},
      connected: true,
      dispose: () => {},
    };
    const handlers = new Map<string, () => void>();
    const chart = {
      symbol: 'TENCENT:600519',
      // 面板会分别订阅 `market:changed` 与 `theme:changed`：按事件名存，别互相覆盖。
      on: (event: string, next: () => void) => { handlers.set(event, next); return () => {}; },
      renderer: { get: () => '#0ecb81', onConfigChanged: () => () => {} },
    } as unknown as StockDetailChart;
    const headerSlot = document.createElement('div');
    document.body.append(headerSlot);
    const view = mount(
      <StockDetailPanel chart={chart} locale="zh" api={fakeApi()} tabStore={fakeTabStore()} stream={stream} headerSlot={headerSlot} />,
    );
    await flush(() => {});
    // 默认 tab（news）一条订阅；tabStore 是异步的，这里只关心"切标时的退订"。
    expect(subscribed).toContain('tencent:600519#news');

    // 面板读的是这一份 chart 的 symbol（真实实现是 Vela 的 cell 状态）。
    (chart as { symbol: string }).symbol = 'TENCENT:000001';
    await flush(() => { handlers.get('market:changed')?.(); });
    // 状态提交后再跑一轮，让 effect 的 cleanup（退订）与新订阅落地。
    await flush(() => {});
    expect(stops).toContain('tencent:600519#news');
    expect(subscribed.at(-1)).toBe('tencent:000001#news');
    view.unmount();
  });
});

describe('StockDetailPanel shell', () => {
  test('四个 tab、默认资讯、testid 与标的解析', async () => {
    const { view, headerSlot } = renderPanel({});
    await flush(async () => {});
    const root = view.query('[data-testid="stock-detail-panel"]');
    expect(root).not.toBeNull();
    expect(root?.getAttribute('data-venue')).toBe('tencent');
    expect(root?.getAttribute('data-ticker')).toBe('600519');
    expect(root?.getAttribute('data-tab')).toBe('news');
    expect([...headerSlot.querySelectorAll('[role="tab"]')].map((one) => one.textContent)).toEqual(['资讯', '公告', '简况', '盘口']);
    expect(view.query('[data-testid="stock-detail-info"]')?.getAttribute('title')).toContain('来源: —');
    expect(view.query('[data-testid="stock-detail-loading"]')).not.toBeNull();
    view.unmount();
    document.body.replaceChildren();
  });

  test('面板 hidden 时不发请求；打开后才取资讯', async () => {
    const panel = document.createElement('div');
    panel.className = 'vela-panel';
    panel.hidden = true;
    const body = document.createElement('div');
    panel.append(body);
    document.body.append(panel);
    const news = vi.fn(async () => ({
      ok: true as const,
      section: 'news' as const,
      source: { id: 'eastmoney:stock', label: { zh: '东方财富', en: 'Eastmoney' } },
      asOf: Date.now(),
      fetchedAt: Date.now(),
      data: { items: [] },
    }));
    const headerSlot = document.createElement('div');
    const view = mount(
      <StockDetailPanel chart={fakeChart()} locale="zh" api={makeApi({ news: news as never })} tabStore={fakeTabStore()} headerSlot={headerSlot} visibilityRoot={body} />,
    );
    await flush(async () => {});
    expect(news).not.toHaveBeenCalled();
    panel.hidden = false;
    await flush(async () => {});
    expect(news).toHaveBeenCalledTimes(1);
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
    // 四个 tab：资讯 → 公告 → 简况 → 盘口。
    expect(view.query('[data-testid="stock-detail-panel"]')?.getAttribute('data-tab')).toBe('announcements');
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

  test('有核心详情面时走新实例：dock 模板、headerSlot、可见性与 destroy', async () => {
    const panel = document.createElement('div');
    panel.className = 'vela-panel';
    const body = document.createElement('div');
    body.className = 'vela-panel-body';
    panel.append(body);
    document.body.append(panel);
    const headerSlot = document.createElement('div');
    panel.append(headerSlot);

    const controller = {
      setTarget: vi.fn(),
      setColors: vi.fn(),
      setEnvironmentVisible: vi.fn(),
      refresh: vi.fn(),
      dispose: vi.fn(),
    };
    const instance = {
      id: 'dock',
      controller,
      View: () => null,
      mount: vi.fn((host: HTMLElement) => {
        const marker = document.createElement('div');
        marker.dataset['testid'] = 'new-dock';
        host.append(marker);
        return () => { marker.remove(); };
      }),
      dispose: vi.fn(),
    } as unknown as InstrumentDetailInstance;
    const create = vi.fn(() => instance);
    const face = { create } as unknown as InstrumentDetailFace;
    setCurrentInvestService({ instrumentDetail: face } as never);
    try {
      let handle!: ReturnType<typeof mountStockDetailPanel>;
      act(() => {
        handle = mountStockDetailPanel({
          chart: fakeChart(),
          body,
          header: { slot: headerSlot, setTitle: vi.fn() },
          locale: 'zh',
          api: fakeApi(),
          tabStore: fakeTabStore(),
        });
      });
      expect(create).toHaveBeenCalledWith(expect.objectContaining({
        variant: 'dock',
        template: 'dock',
        headerSlot,
      }));
      expect(body.querySelector('[data-testid="new-dock"]')).not.toBeNull();
      act(() => { handle.onOpen(); });
      expect(controller.refresh).toHaveBeenCalled();
      act(() => { handle.onChart(fakeChart('TENCENT:000001')); });
      expect(controller.setTarget).toHaveBeenLastCalledWith({ instrumentId: 'TENCENT:000001' });
      act(() => { handle.destroy(); });
      expect(instance.dispose).toHaveBeenCalled();
      expect(panel.classList.contains('dsh-invest-stock-detail-panel')).toBe(false);
    } finally {
      setCurrentInvestService(undefined);
      document.body.replaceChildren();
    }
  });
});

function makeApi(overrides: Partial<DetailApi> = {}): DetailApi {
  const never = () => new Promise<never>(() => {});
  return {
    news: vi.fn(never) as never,
    announcements: vi.fn(never) as never,
    profile: vi.fn(never) as never,
    depth: vi.fn(never) as never,
    ...overrides,
  };
}

function renderWith(api: DetailApi, options: { tab?: 'news' | 'profile' | 'depth'; visibilityRoot?: HTMLElement } = {}) {
  return renderPanel({
    tabStore: fakeTabStore(options.tab),
    ...(options.visibilityRoot === undefined ? {} : { visibilityRoot: options.visibilityRoot }),
    // renderPanel 目前只接受 chart/tabStore/headerSlot；这里直接 mount 以便传 api/visibilityRoot
  });
}

describe('news tab', () => {
  test('列表、来源/时间、外链与加载更多', async () => {
    const pages = [
      {
        ok: true as const,
        section: 'news' as const,
        source: { id: 'eastmoney:stock', label: { zh: '东方财富', en: 'Eastmoney' } },
        asOf: Date.parse('2026-11-05T10:00:00+08:00'),
        fetchedAt: Date.parse('2026-11-05T10:01:00+08:00'),
        data: {
          items: [
            { id: '1', title: '第一条', source: '证券时报', publishedAt: Date.now() - 60_000, url: 'https://example.com/1' },
            { id: '2', title: '第二条', source: '东财', publishedAt: Date.now() - 3_600_000 },
          ],
          nextCursor: '2',
        },
      },
      {
        ok: true as const,
        section: 'news' as const,
        source: { id: 'eastmoney:stock', label: { zh: '东方财富', en: 'Eastmoney' } },
        asOf: Date.now(),
        fetchedAt: Date.now(),
        data: { items: [{ id: '3', title: '第三条', source: '东财', publishedAt: Date.now() }] },
      },
    ];
    const news = vi.fn(async () => pages.shift()!);
    const api = makeApi({ news: news as never });
    const headerSlot = document.createElement('div');
    document.body.append(headerSlot);
    const view = mount(
      <StockDetailPanel chart={fakeChart()} locale="zh" api={api} tabStore={fakeTabStore()} headerSlot={headerSlot} />,
    );
    await flush(async () => {});
    const items = view.queryAll('[data-testid="stock-detail-news-item"]');
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('第一条');
    expect(items[0]?.getAttribute('target')).toBe('_blank');
    expect(items[0]?.getAttribute('rel')).toContain('noopener');
    expect(view.query('[data-testid="stock-detail-info"]')?.getAttribute('title')).toContain('东方财富');
    await flush(async () => {
      (view.query('[data-testid="stock-detail-news-more"]') as HTMLButtonElement).click();
    });
    await flush(async () => {});
    expect(view.queryAll('[data-testid="stock-detail-news-item"]')).toHaveLength(3);
    expect(view.query('[data-testid="stock-detail-news-more"]')).toBeNull();
    view.unmount();
    document.body.replaceChildren();
  });

  test('加载更多失败 → 错误卡，不是未处理 rejection', async () => {
    const news = vi.fn()
      .mockResolvedValueOnce({
        ok: true as const,
        section: 'news' as const,
        source: { id: 'eastmoney:stock', label: { zh: '东方财富', en: 'Eastmoney' } },
        asOf: Date.now(),
        fetchedAt: Date.now(),
        data: { items: [{ id: '1', title: '第一条', source: '东财', publishedAt: Date.now() }], nextCursor: '2' },
      })
      .mockRejectedValueOnce(new Error('第二页崩了'));
    const api = makeApi({ news: news as never });
    const headerSlot = document.createElement('div');
    document.body.append(headerSlot);
    const view = mount(
      <StockDetailPanel chart={fakeChart()} locale="zh" api={api} tabStore={fakeTabStore()} headerSlot={headerSlot} />,
    );
    await flush(async () => {});
    await flush(async () => {
      (view.query('[data-testid="stock-detail-news-more"]') as HTMLButtonElement).click();
    });
    await flush(async () => {});
    expect(view.query('[data-testid="stock-detail-error"]')?.textContent).toContain('第二页崩了');
    expect(view.query('[data-testid="stock-detail-retry"]')).not.toBeNull();
    view.unmount();
    document.body.replaceChildren();
  });

  test('not-covered → 空态；502 → 错误卡 + 重试', async () => {
    const api = makeApi({
      news: vi.fn(async () => ({ ok: false as const, code: 'not-covered' as const, message: '没有资讯。', retryable: false })) as never,
    });
    const headerSlot = document.createElement('div');
    document.body.append(headerSlot);
    const view = mount(<StockDetailPanel chart={fakeChart()} locale="zh" api={api} tabStore={fakeTabStore()} headerSlot={headerSlot} />);
    await flush(async () => {});
    expect(view.query('[data-testid="stock-detail-empty"]')?.textContent).toContain('没有资讯');
    view.unmount();
    document.body.replaceChildren();

    const api2 = makeApi({
      news: vi.fn(async () => ({ ok: false as const, code: 'upstream-error' as const, message: '崩了', retryable: true })) as never,
    });
    const slot2 = document.createElement('div');
    document.body.append(slot2);
    const view2 = mount(<StockDetailPanel chart={fakeChart()} locale="zh" api={api2} tabStore={fakeTabStore()} headerSlot={slot2} />);
    await flush(async () => {});
    expect(view2.query('[data-testid="stock-detail-error"]')?.textContent).toContain('崩了');
    expect(view2.query('[data-testid="stock-detail-retry"]')).not.toBeNull();
    view2.unmount();
    document.body.replaceChildren();
  });

  test('unavailable → 错误卡（可重试），不是空态', async () => {
    const api = makeApi({
      news: vi.fn(async () => ({ ok: false as const, code: 'unavailable' as const, message: '缺少凭据', retryable: true })) as never,
    });
    const headerSlot = document.createElement('div');
    document.body.append(headerSlot);
    const view = mount(<StockDetailPanel chart={fakeChart()} locale="zh" api={api} tabStore={fakeTabStore()} headerSlot={headerSlot} />);
    await flush(async () => {});
    expect(view.query('[data-testid="stock-detail-error"]')?.textContent).toContain('缺少凭据');
    expect(view.query('[data-testid="stock-detail-retry"]')).not.toBeNull();
    view.unmount();
    document.body.replaceChildren();
  });
});

describe('profile tab', () => {
  const sections: ProfileSection[] = Array.from({ length: 15 }, (_, index) => ({
    id: `s${index + 1}`,
    title: `第${index + 1}段`,
    kind: 'facts',
    facts: [{ label: '字段', value: `值${index + 1}` }],
  }));
  sections[3] = { id: 's4', title: '表格', kind: 'table', columns: ['列A', '列B'], rows: [['a', 'b']] };
  sections[4] = { id: 's5', title: '文本', kind: 'text', text: '一段说明' };

  test('财务/主营有 KPI 与柱状可视化', async () => {
    const visualSections: ProfileSection[] = [
      { id: 'overview', title: '公司概况', kind: 'facts', facts: [{ label: '行业', value: '白酒' }] },
      { id: 'financials', title: '主要财务指标', kind: 'table', columns: ['报告期', '营业收入', '营收同比', '归母净利润', '净利同比', '扣非净利', 'EPS', 'ROE', '毛利率', '净利率', '资产负债率', '每股经营现金流'], rows: [
        ['2026三季报', '1000.00亿', '10%', '500.00亿', '12%', '490.00亿', '10', '20%', '90%', '50%', '10%', '5'],
        ['2025年报', '800.00亿', '8%', '400.00亿', '9%', '390.00亿', '8', '18%', '89%', '49%', '11%', '4'],
      ] },
      { id: 'business', title: '主营构成', kind: 'table', columns: ['类型', '项目', '收入', '占比', '毛利率'], rows: [
        ['产品', '茅台酒', '900.00亿', '90.00%', '94.00%'],
        ['产品', '其他', '100.00亿', '10.00%', '80.00%'],
      ] },
    ];
    const api = makeApi({ profile: vi.fn(async () => ({
      ok: true as const,
      section: 'profile' as const,
      source: { id: 'eastmoney:stock', label: { zh: '东方财富', en: 'Eastmoney' } },
      asOf: Date.now(),
      fetchedAt: Date.now(),
      data: { title: '贵州茅台', sections: visualSections },
    })) as never });
    const headerSlot = document.createElement('div');
    const view = mount(<StockDetailPanel chart={fakeChart()} locale="zh" api={api} tabStore={fakeTabStore('profile')} headerSlot={headerSlot} />);
    await flush(async () => {});
    expect(view.query('[data-testid="stock-detail-profile-kpis"]')?.textContent).toContain('1000.00亿');
    expect(view.queryAll('[data-testid="stock-detail-profile-kpi"]')).toHaveLength(4);
    expect(view.query('[data-testid="stock-detail-financial-chart"]')).not.toBeNull();
    expect(view.query('[data-testid="stock-detail-business-chart"]')).not.toBeNull();
    view.unmount();
    document.body.replaceChildren();
  });

  test('抬头带期间与更新时间；数字列右对齐、文字列不右对齐', async () => {
    const updatedAt = Date.now() - 3 * 3_600_000;
    const api = makeApi({
      profile: vi.fn(async () => ({
        ok: true as const,
        section: 'profile' as const,
        source: { id: 'eastmoney:stock', label: { zh: '东方财富', en: 'Eastmoney' } },
        asOf: Date.now(),
        fetchedAt: Date.now(),
        data: {
          title: '贵州茅台',
          subtitle: '600519 · 白酒',
          updatedAt,
          sections: [
            { id: 'financials', title: '主要财务指标', kind: 'table', columns: ['报告期', '营业收入', '机构'], rows: [
              ['2026三季报', '1000.00亿', '中信证券'],
              ['2025年报', '800.00亿', '华泰证券'],
            ] },
          ],
        },
      })) as never,
    });
    const headerSlot = document.createElement('div');
    document.body.append(headerSlot);
    const view = mount(<StockDetailPanel chart={fakeChart()} locale="zh" api={api} tabStore={fakeTabStore('profile')} headerSlot={headerSlot} />);
    await flush(async () => {});
    const profile = view.query('[data-testid="stock-detail-profile"]');
    expect(profile?.textContent).toContain('600519 · 白酒');
    expect(profile?.textContent).toContain('更新于 3小时前');
    // 数字离开期间就没有口径:数字带必须写明报告期。
    expect(profile?.textContent).toContain('2026三季报');
    const numeric = view.queryAll('.dsh-invest-detail-table thead th')[1];
    const text = view.queryAll('.dsh-invest-detail-table thead th')[2];
    expect(numeric?.getAttribute('class') ?? '').toContain('is-numeric');
    expect(text?.getAttribute('class') ?? '').not.toContain('is-numeric');
    view.unmount();
    document.body.replaceChildren();
  });

  test('15 段、默认前 3 展开、全部展开/收起、warning', async () => {
    const api = makeApi({
      profile: vi.fn(async () => ({
        ok: true as const,
        section: 'profile' as const,
        source: { id: 'eastmoney:stock', label: { zh: '东方财富', en: 'Eastmoney' } },
        asOf: Date.now(),
        fetchedAt: Date.now(),
        data: { title: '贵州茅台', subtitle: '600519 · 白酒', sections, warnings: ['财务暂时失败'] },
      })) as never,
    });
    const headerSlot = document.createElement('div');
    document.body.append(headerSlot);
    const view = mount(<StockDetailPanel chart={fakeChart()} locale="zh" api={api} tabStore={fakeTabStore('profile')} headerSlot={headerSlot} />);
    await flush(async () => {});
    expect(view.queryAll('[data-testid^="stock-detail-section-s"]')).toHaveLength(15);
    expect(view.query('[data-testid="stock-detail-section-s1"]')?.getAttribute('data-open')).toBe('1');
    expect(view.query('[data-testid="stock-detail-section-s3"]')?.getAttribute('data-open')).toBe('1');
    expect(view.query('[data-testid="stock-detail-section-s4"]')?.getAttribute('data-open')).toBe('0');
    expect(view.query('[data-testid="stock-detail-section-s4"]')?.textContent).toContain('表格');
    // 折叠行右端给一行摘要:展开前也能看到里面第一行的内容。
    expect(view.query('[data-testid="stock-detail-section-s4"]')?.textContent).toContain('a · b');
    expect(view.query('[data-testid="stock-detail-warning"]')?.textContent).toContain('财务暂时失败');
    await flush(async () => {
      (view.query('[data-testid="stock-detail-expand-all"]') as HTMLButtonElement).click();
    });
    expect(view.query('[data-testid="stock-detail-section-s15"]')?.getAttribute('data-open')).toBe('1');
    expect(view.query('[data-testid="stock-detail-section-s4"]')?.textContent).toContain('列A');
    await flush(async () => {
      (view.queryAll('[data-testid="stock-detail-section-toggle"]')[0] as HTMLButtonElement).click();
    });
    expect(view.query('[data-testid="stock-detail-section-s1"]')?.getAttribute('data-open')).toBe('0');
    view.unmount();
    document.body.replaceChildren();
  });
});

describe('depth tab', () => {
  function depthResponse(last = 10, stale = false) {
    return {
      ok: true as const,
      section: 'depth' as const,
      source: { id: 'tencent:depth', label: { zh: '腾讯行情', en: 'Tencent Finance' } },
      asOf: Date.parse('2026-11-05T14:32:05+08:00'),
      fetchedAt: Date.now(),
      stale,
      data: {
        name: '贵州茅台',
        last,
        prevClose: 9.8,
        open: 9.9,
        high: 10.2,
        low: 9.7,
        change: last - 9.8,
        changePct: ((last - 9.8) / 9.8) * 100,
        volume: 100_000,
        turnover: 120_000_000,
        turnoverRate: 1.2,
        limitUp: 10.78,
        limitDown: 8.82,
        currency: 'CNY',
        timezone: 'Asia/Shanghai',
        bids: [{ price: last, volume: 100 }, { price: last - 0.01, volume: 80 }],
        asks: [{ price: last + 0.01, volume: 90 }, { price: last + 0.02, volume: 70 }],
        stale,
        ...(stale ? { note: '停牌/非实时' } : {}),
      },
    };
  }

  test('五档顺序、统计、缺失档 —、时区与 stale', async () => {
    const api = makeApi({ depth: vi.fn(async () => depthResponse(10, true)) as never });
    const headerSlot = document.createElement('div');
    document.body.append(headerSlot);
    const view = mount(<StockDetailPanel chart={fakeChart()} locale="zh" api={api} tabStore={fakeTabStore('depth')} headerSlot={headerSlot} />);
    await flush(async () => {});
    expect(view.query('[data-testid="stock-detail-depth"]')).not.toBeNull();
    expect(view.query('[data-testid="stock-detail-ask-5"]')?.textContent).toContain('—');
    expect(view.query('[data-testid="stock-detail-ask-1"]')?.textContent).toContain('10.01');
    expect(view.query('[data-testid="stock-detail-bid-1"]')?.textContent).toContain('10.00');
    expect(view.query('[data-testid="stock-detail-bid-5"]')?.textContent).toContain('—');
    expect(view.query('[data-testid="stock-detail-last"]')?.textContent).toBe('10.00');
    expect(view.query('[data-testid="stock-detail-change"]')?.textContent).toContain('+2.04%');
    expect(view.query('[data-testid="stock-detail-depth-time"]')?.textContent).toContain('14:32:05');
    expect(view.query('[data-testid="stock-detail-stale"]')?.textContent).toContain('非实时');
    view.unmount();
    document.body.replaceChildren();
  });

  test('可见时订阅 WS；推送更新盘口，hidden 后退订', async () => {
    let onSnapshot: ((response: unknown) => void) | undefined;
    const unsubscribe = vi.fn();
    const stream: DetailStream = {
      subscribe: vi.fn((_query, snapshot) => {
        onSnapshot = snapshot as (response: unknown) => void;
        return unsubscribe;
      }),
      onStatus: () => () => {},
      connected: true,
      dispose: () => {},
    };
    const depth = vi.fn(async () => depthResponse(10));
    const api = makeApi({ depth: depth as never });
    const panel = document.createElement('div');
    panel.className = 'vela-panel';
    const body = document.createElement('div');
    panel.append(body);
    document.body.append(panel);
    const headerSlot = document.createElement('div');
    document.body.append(headerSlot);
    const view = mount(<StockDetailPanel chart={fakeChart()} locale="zh" api={api} tabStore={fakeTabStore('depth')} stream={stream} headerSlot={headerSlot} visibilityRoot={body} />);
    body.append(view.container);
    await flush(async () => {});
    expect(depth).toHaveBeenCalledTimes(1);
    expect(stream.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ section: 'depth', venue: 'tencent', ticker: '600519' }),
      expect.any(Function),
      expect.any(Function),
    );
    await flush(async () => { onSnapshot?.(depthResponse(11)); });
    expect(view.query('[data-testid="stock-detail-last"]')?.textContent).toBe('11.00');
    panel.hidden = true;
    await flush(async () => { await Promise.resolve(); });
    expect(unsubscribe).toHaveBeenCalled();
    view.unmount();
    document.body.replaceChildren();
  });
});

describe('Vela colors', () => {
  test('根上的颜色变量来自 renderer.get，并在配置/主题变化后更新', async () => {
    let onChange: (() => void) | undefined;
    let onTheme: (() => void) | undefined;
    let up = '#111111';
    let down = '#222222';
    const chart: StockDetailChart = {
      symbol: 'TENCENT:600519',
      on: (event, handler) => {
        if (event === 'theme:changed') onTheme = handler;
        return () => {};
      },
      renderer: {
        get: (key) => (key === 'upColor' ? up : down),
        onConfigChanged: (cb) => { onChange = cb; return () => {}; },
      },
    };
    const { view } = renderPanel({ chart });
    await flush(async () => {});
    const root = view.query('[data-testid="stock-detail-panel"]') as HTMLElement;
    expect(root.getAttribute('data-up-color')).toBe('#111111');
    expect(root.getAttribute('data-down-color')).toBe('#222222');
    expect(root.style.getPropertyValue('--dsh-detail-up')).toBe('#111111');
    up = '#333333';
    down = '#444444';
    await flush(async () => { onChange?.(); onTheme?.(); });
    expect(root.getAttribute('data-up-color')).toBe('#333333');
    expect(root.getAttribute('data-down-color')).toBe('#444444');
    view.unmount();
    document.body.replaceChildren();
  });

  test('读色失败时退回默认配色（红涨绿跌），不崩', async () => {
    const chart: StockDetailChart = {
      symbol: 'TENCENT:600519',
      on: () => () => {},
      renderer: {
        get: () => { throw new Error('unsupported'); },
        getConfig: () => ({}),
        onConfigChanged: () => () => {},
      },
    };
    const { view } = renderPanel({ chart });
    await flush(async () => {});
    const root = view.query('[data-testid="stock-detail-panel"]') as HTMLElement;
    // 读不到 Vela 配置时退回插件默认（A 股习惯：红涨绿跌），而不是 Vela 的绿涨红跌。
    expect(root.getAttribute('data-up-color')).toBe('#f6465d');
    expect(root.getAttribute('data-down-color')).toBe('#0ecb81');
    view.unmount();
    document.body.replaceChildren();
  });
});
