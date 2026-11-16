/**
 * 标的详情页:header 切标的、盘口/资讯/简况的顺序、搜索与返回。
 *
 * 这个文件只钉**页面自己的行为**;盘口/资讯/简况三段的渲染由
 * stock-detail-panel.spec.tsx 覆盖(两边共用同一个 DetailSectionBody)。
 */

import { describe, expect, test, vi } from 'vitest';
import { act } from 'react';
vi.mock('../../src/client/components/instrument-detail-chart.tsx', async () => {
  const { createElement } = await import('react');
  return {
    InstrumentDetailChart: () => createElement('div', { 'data-testid': 'fake-detail-chart' }),
  };
});

import { InstrumentDetailPage } from '../../src/client/components/instrument-detail-page.tsx';
import type { DetailApi } from '../../src/client/detail-api.ts';
import type { DepthSnapshot } from '../../src/shared/detail.ts';
import { flush, mount } from './helpers/kit.ts';

const BTC = { id: 'binance:BTCUSDT', name: '比特币', code: 'BTCUSDT' };
const ETH = { id: 'binance:ETHUSDT', name: '以太坊', code: 'ETHUSDT' };
const SOL = { id: 'binance:SOLUSDT', name: 'Solana', code: 'SOLUSDT' };

function depthResponse(price: number): {
  ok: true; section: 'depth'; source: { id: string; label: { zh: string; en: string } };
  asOf: number; fetchedAt: number; data: DepthSnapshot;
} {
  return {
    ok: true,
    section: 'depth',
    source: { id: 'test:depth', label: { zh: '测试盘口', en: 'Test depth' } },
    asOf: 1_700_000_000_000,
    fetchedAt: 1_700_000_001_000,
    data: {
      name: '比特币',
      last: price,
      prevClose: price - 1,
      changePct: 1.5,
      open: price - 2,
      high: price + 3,
      low: price - 3,
      volume: 1_000,
      turnover: 2_000,
      bids: [{ price: price - 0.1, volume: 10 }],
      asks: [{ price: price + 0.1, volume: 20 }],
    },
  };
}

function fakeApi(): DetailApi {
  return {
    news: vi.fn(async () => ({
      ok: false as const,
      code: 'not-covered' as const,
      message: '没有资讯。',
      retryable: false,
    })),
    profile: vi.fn(async () => ({
      ok: false as const,
      code: 'not-covered' as const,
      message: '没有简况。',
      retryable: false,
    })),
    depth: vi.fn(async () => depthResponse(100)),
  };
}

function render(props: Partial<Parameters<typeof InstrumentDetailPage>[0]> = {}) {
  const api = props.api ?? fakeApi();
  const onSelect = props.onSelect ?? vi.fn();
  const onSearch = props.onSearch ?? vi.fn();
  const onBack = props.onBack ?? vi.fn();
  const view = mount(
    <InstrumentDetailPage
      locale="zh"
      active={BTC.id}
      symbols={[BTC, ETH, SOL]}
      api={api}
      onSelect={onSelect}
      onSearch={onSearch}
      onBack={onBack}
      variant="full"
      {...props}
    />,
  );
  return { view, api, onSelect, onSearch, onBack };
}

describe('InstrumentDetailPage', () => {
  test('默认盘口,tab 顺序是 盘口/资讯/简况', async () => {
    const { view, api } = render();
    await flush(async () => {});
    const tabs = view.queryAll('[role="tab"]').map((one) => one.textContent);
    expect(tabs).toEqual(['盘口', '资讯', '简况']);
    expect(view.query('[data-testid="instrument-detail-page"]')?.getAttribute('data-tab')).toBe('depth');
    expect(api.depth).toHaveBeenCalledTimes(1);
    expect((api.depth as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toMatchObject({
      venue: 'binance',
      ticker: 'BTCUSDT',
    });
    // 主表给的名称与价格先画出来,不必等详情接口。
    expect(view.query('[data-testid="instrument-detail-identity"]')?.textContent).toContain('比特币');
    expect(view.query('[data-testid="instrument-detail-price"]')?.textContent).toContain('100.00');
    view.unmount();
  });

  test('切 tab 才拉对应 section;切标的清掉上一只的内容', async () => {
    const api = fakeApi();
    const view = mount(
      <InstrumentDetailPage locale="zh" active={BTC.id} symbols={[BTC, ETH]} api={api} variant="full" />,
    );
    await flush(async () => {});
    act(() => {
      (view.query('[data-testid="instrument-detail-tab-news"]') as HTMLButtonElement).click();
    });
    await flush(async () => {});
    expect(api.news).toHaveBeenCalledTimes(1);
    expect((api.news as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toMatchObject({ ticker: 'BTCUSDT' });

    view.rerender(
      <InstrumentDetailPage locale="zh" active={ETH.id} symbols={[BTC, ETH]} api={api} variant="full" />,
    );
    await flush(async () => {});
    // 切 tab 后停在资讯:换标的重读的是当前 tab,不是盘口。
    const calls = (api.news as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.at(-1)?.[0]).toMatchObject({ ticker: 'ETHUSDT' });
    // 上一只的行情/名称不能留着。
    expect(view.query('[data-testid="instrument-detail-price"]')?.textContent).not.toContain('100.00');
    view.unmount();
  });

  test('header 的上一只/下一只回绕;搜索与返回各走一个入口', async () => {
    const { view, onSelect, onSearch, onBack } = render();
    await flush(async () => {});
    act(() => { (view.query('[data-testid="instrument-detail-next"]') as HTMLButtonElement).click(); });
    expect(onSelect).toHaveBeenLastCalledWith(ETH.id);
    act(() => { (view.query('[data-testid="instrument-detail-prev"]') as HTMLButtonElement).click(); });
    expect(onSelect).toHaveBeenLastCalledWith(SOL.id);
    act(() => { (view.query('[data-testid="instrument-detail-search"]') as HTMLButtonElement).click(); });
    expect(onSearch).toHaveBeenCalledTimes(1);
    act(() => { (view.query('[data-testid="instrument-detail-back"]') as HTMLButtonElement).click(); });
    expect(onBack).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('header 左右滑动切标的:横向位移够大才生效', async () => {
    const { view, onSelect } = render();
    await flush(async () => {});
    const switcher = view.query('[data-testid="instrument-detail-switcher"]') as HTMLElement;
    act(() => {
      switcher.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 220, clientY: 80 }));
      switcher.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 120, clientY: 84 }));
    });
    // 向左滑 = 下一只。
    expect(onSelect).toHaveBeenLastCalledWith(ETH.id);
    act(() => {
      switcher.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 120, clientY: 80 }));
      switcher.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 210, clientY: 78 }));
    });
    // 向右滑 = 上一只(从 BTC 回绕到 SOL)。
    expect(onSelect).toHaveBeenLastCalledWith(SOL.id);
    // 纵向/过小的位移不改标的。
    const calls = (onSelect as ReturnType<typeof vi.fn>).mock.calls.length;
    act(() => {
      switcher.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 40 }));
      switcher.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 108, clientY: 120 }));
    });
    expect((onSelect as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls);
    view.unmount();
  });

  test('窄屏整页给返回;宽屏右栏不给返回,搜索仍在', async () => {
    const full = render();
    await flush(async () => {});
    expect(full.view.query('[data-testid="instrument-detail-back"]')).not.toBeNull();
    full.view.unmount();

    const split = mount(
      <InstrumentDetailPage
        locale="zh"
        active={BTC.id}
        symbols={[BTC, ETH]}
        api={fakeApi()}
        onSearch={vi.fn()}
        variant="split"
      />,
    );
    await flush(async () => {});
    expect(split.query('[data-testid="instrument-detail-back"]')).toBeNull();
    expect(split.query('[data-testid="instrument-detail-search"]')).not.toBeNull();
    split.unmount();
  });

  test('整页详情打开时焦点在返回,Esc 也是返回', async () => {
    const { view, onBack } = render();
    await flush(async () => {});
    const back = view.query('[data-testid="instrument-detail-back"]') as HTMLButtonElement;
    expect(document.activeElement).toBe(back);
    act(() => {
      back.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onBack).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('失败给出可重试的说明,重试再发一次', async () => {
    const depth = vi.fn()
      .mockResolvedValueOnce({ ok: false as const, code: 'upstream-error' as const, message: '上游不可用', retryable: true })
      .mockResolvedValueOnce(depthResponse(101));
    const api = { ...fakeApi(), depth } as DetailApi;
    const view = mount(
      <InstrumentDetailPage locale="zh" active={BTC.id} symbols={[BTC]} api={api} variant="full" />,
    );
    await flush(async () => {});
    expect(view.query('[data-testid="stock-detail-error"]')?.textContent).toContain('上游不可用');
    act(() => {
      (view.query('[data-testid="stock-detail-retry"]') as HTMLButtonElement).click();
    });
    await flush(async () => {});
    expect(depth).toHaveBeenCalledTimes(2);
    expect(view.query('[data-testid="stock-detail-error"]')).toBeNull();
    view.unmount();
  });

  test('向下滚动后 header 第二行变为最新价和涨跌幅', async () => {
    const { view } = render();
    await flush(async () => {});
    const page = view.query('[data-testid="instrument-detail-page"]') as HTMLElement;
    const scroll = view.query('[data-testid="instrument-detail-scroll"]') as HTMLElement;
    expect(page.getAttribute('data-condensed')).toBe('false');
    Object.defineProperty(scroll, 'scrollTop', { value: 120, configurable: true });
    act(() => { scroll.dispatchEvent(new Event('scroll', { bubbles: true })); });
    expect(page.getAttribute('data-condensed')).toBe('true');
    const quote = view.query('[data-testid="instrument-detail-header-quote"]');
    expect(quote?.textContent).toContain('100.00');
    expect(quote?.textContent).toContain('1.50');
    Object.defineProperty(scroll, 'scrollTop', { value: 0, configurable: true });
    act(() => { scroll.dispatchEvent(new Event('scroll', { bubbles: true })); });
    expect(page.getAttribute('data-condensed')).toBe('false');
    view.unmount();
  });

  test('tab 内容支持横向 swipe 切到下一段', async () => {
    const { view, api } = render();
    await flush(async () => {});
    const body = view.query('[data-testid="instrument-detail-body"]') as HTMLElement;
    act(() => {
      body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 320, clientY: 420 }));
      body.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 160, clientY: 422 }));
      body.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 160, clientY: 422 }));
    });
    await flush(async () => {});
    expect(view.query('[data-testid="instrument-detail-page"]')?.getAttribute('data-tab')).toBe('news');
    expect(api.news).toHaveBeenCalledTimes(1);
    view.unmount();
  });
});
