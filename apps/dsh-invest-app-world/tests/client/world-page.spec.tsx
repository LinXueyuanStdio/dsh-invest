import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { SnapshotPayload } from '../../src/shared/contracts.ts';
import { WorldPage } from '../../src/client/world-page.tsx';
import { translatorFor } from '../../src/client/i18n.ts';
import {
  DEFAULT_WORLD_PREFS,
  WORLD_PREF_KEY,
  type PrefsStorage,
  type WorldPrefs,
} from '../../src/client/prefs.ts';
import { applyColorScheme } from './helpers/core-client.ts';
import { mount, settle, typeInto } from './helpers/kit.ts';
import { worldData, worldPayload } from './helpers/world-data.ts';

function memoryStorage(prefs?: Partial<WorldPrefs>): PrefsStorage {
  const values = new Map<string, string>();
  if (prefs !== undefined) {
    values.set(WORLD_PREF_KEY, JSON.stringify({ ...DEFAULT_WORLD_PREFS, ...prefs }));
  }
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
  };
}

function byTestId(root: ParentNode, id: string): HTMLElement | null {
  return root.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
}

describe('WorldPage', () => {
  it('区分未配置、重试后合法的空横截面和可着色数据', async () => {
    const { api } = worldData();
    const subscribe = api.scene.subscribe;
    let attempts = 0;
    api.scene.subscribe = (id, params, onData, onError, onStatus) => {
      if (id !== 'world:snapshot') return subscribe(id, params, onData, onError, onStatus);
      if (++attempts === 1) onError?.({ code: 'unconfigured', message: '', retryable: false });
      else {
        const payload = worldPayload(id, params as Record<string, unknown>) as SnapshotPayload;
        onData({ data: { ...payload, rows: [] }, asOf: 42 });
      }
      return () => {};
    };
    const t = translatorFor('zh');
    const page = mount(<WorldPage autoTour={false} data={api} t={t} locale="zh" storage={memoryStorage()} />);
    try {
      await settle();
      const alert = page.query('.dsh-invest-world-globe [role="alert"]')!;
      expect(alert.textContent).toContain(t('globe.unconfigured'));
      act(() => alert.querySelector('button')!.click());
      await settle();
      expect(page.query('.dsh-invest-world-globe')!.textContent).toContain(t('globe.empty'));
      expect(attempts).toBe(2);
    } finally { page.unmount(); }
  });

  it('切换年份后首帧失败不能把上一年的成功当成当前帧，重试触发刷新', async () => {
    const { api } = worldData();
    api.scene.peek = (id, params) => id === 'world:snapshot' && (params as { year?: string }).year
      ? { data: worldPayload(id, { ...(params as object), year: '2024' }), asOf: 42 }
      : undefined;
    const subscribe = api.scene.subscribe;
    let fail = true;
    api.scene.subscribe = (id, params, onData, onError, onStatus) => {
      if (fail && id === 'world:snapshot' && (params as { year?: string }).year) {
        fail = false;
        onError?.({ code: 'upstream-error', message: 'unavailable', retryable: true });
        return () => {};
      }
      return subscribe(id, params, onData, onError, onStatus);
    };
    const mounted = mount(<WorldPage autoTour={false} data={api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />);
    try {
      await settle();
      act(() => { byTestId(mounted.container, 'world-year-prev')!.click(); });
      await settle();
      const retry = mounted.query('.dsh-invest-world-globe [role="alert"] button') as HTMLButtonElement;
      expect(retry).not.toBeNull();
      expect(mounted.query('.dsh-invest-world-legend-ticks')).toBeNull();
      act(() => { retry.click(); });
      await settle();
      expect(api.scene.refresh).toHaveBeenCalledWith('world:snapshot', expect.objectContaining({ year: '2023' }));
      expect(mounted.query('.dsh-invest-world-legend-ticks')).not.toBeNull();
    } finally { mounted.unmount(); }
  });

  it('国家目录失败时国界可以先着色，重试只刷新目录', async () => {
    const { api } = worldData();
    const subscribe = api.scene.subscribe;
    let fail = true;
    api.scene.subscribe = (id, params, onData, onError, onStatus) => {
      if (fail && id === 'world:countries') {
        fail = false;
        onError?.({ code: 'upstream-error', message: 'unavailable', retryable: true });
        return () => {};
      }
      return subscribe(id, params, onData, onError, onStatus);
    };
    const mounted = mount(<WorldPage autoTour={false} data={api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />);
    try {
      await settle();
      expect(mounted.query('.dsh-invest-world-legend-ticks')).not.toBeNull();
      expect(mounted.query('.dsh-invest-world-globe [role="alert"]')?.textContent).toContain('国家目录');
      act(() => { (mounted.query('.dsh-invest-world-globe [role="alert"] button') as HTMLButtonElement).click(); });
      await settle();
      expect(api.scene.refresh).toHaveBeenCalledWith('world:countries', {});
      expect(mounted.query('.dsh-invest-world-globe [role="alert"]')).toBeNull();
    } finally { mounted.unmount(); }
  });

  it('读取真实形状的数据，呈现世界脉搏、排行、图例与收入组', async () => {
    const data = worldData();
    const mounted = mount(
      <WorldPage autoTour={false}
        data={data.api}
        t={translatorFor('zh')}
        locale="zh"
        storage={memoryStorage()}
      />,
    );
    await settle();
    const page = byTestId(mounted.container, 'world-page')!;
    expect(page.dataset['indicator']).toBe('NY.GDP.PCAP.CD');
    const heading = mounted.container.querySelector('h1');
    expect(heading?.textContent).toBe('世界');
    expect(heading?.className).toContain('dsh-invest-world-sr-only');
    expect(mounted.text()).toContain('世界脉搏');
    expect(mounted.text()).toContain('世界切面');
    expect(mounted.text()).toContain('人均国内生产总值');
    expect(byTestId(mounted.container, 'world-legend')).not.toBeNull();
    expect(mounted.queryAll('.dsh-invest-world-rank-row')).toHaveLength(6);
    expect(byTestId(mounted.container, 'world-pulse-NY.GDP.MKTP.CD')?.textContent).toContain('110');
    expect(byTestId(mounted.container, 'world-pulse-NY.GDP.MKTP.CD')?.textContent).toContain('万亿');
    expect(byTestId(mounted.container, 'world-overview-stats')?.textContent).toContain('$25,000');
    expect(byTestId(mounted.container, 'world-overview-stats')?.textContent).toContain('$39,667');
    expect(data.countOf('world:snapshot')).toBe(1);
    expect(data.countOf('world:countries')).toBe(1);
    expect(data.countOf('world:boundaries')).toBe(1);
    mounted.unmount();
  });

  it('点击排行进入国家档案，画像指标与当前趋势都可读到', async () => {
    const data = worldData();
    const mounted = mount(
      <WorldPage autoTour={false} data={data.api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />,
    );
    await settle();
    const row = byTestId(mounted.container, 'world-rank-top-CHN');
    expect(row).not.toBeNull();
    act(() => { row!.click(); });
    await settle();
    await settle();
    expect(byTestId(mounted.container, 'world-page')?.dataset['selectedCountry']).toBe('CHN');
    expect(byTestId(mounted.container, 'world-dossier')).not.toBeNull();
    expect(byTestId(mounted.container, 'world-dossier')?.textContent).toContain('中国');
    expect(byTestId(mounted.container, 'world-dossier')?.textContent).toContain('中高收入');
    expect(mounted.queryAll('[data-testid^="world-profile-metric-"]')).toHaveLength(12);
    expect(byTestId(mounted.container, 'world-profile-metric-NY.GDP.PCAP.PP.CD')?.textContent).toContain('$23,000');
    expect(byTestId(mounted.container, 'world-selected-trend')?.querySelector('svg')).not.toBeNull();

    const compare = byTestId(mounted.container, 'world-compare-toggle')!;
    expect(compare.getAttribute('aria-pressed')).toBe('false');
    act(() => { compare.click(); });
    await settle();
    expect(byTestId(mounted.container, 'world-compare')).not.toBeNull();
    expect(byTestId(mounted.container, 'world-compare-toggle')?.getAttribute('aria-pressed')).toBe('true');
    expect(mounted.text()).toContain('已加入对比');
    mounted.unmount();
  });

  it('切换着色方式、议题与年份；回到最新可用的开关生效', async () => {
    const data = worldData();
    const mounted = mount(
      <WorldPage autoTour={false} data={data.api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />,
    );
    await settle();
    const modeToggle = byTestId(mounted.container, 'world-mode-toggle')!;
    const ticks = () => mounted.queryAll('.dsh-invest-world-legend-ticks span').map(el => el.textContent);
    expect(ticks()[0]).toContain('$9,000');
    expect(ticks()[2]).toContain('$85,000');
    expect(modeToggle.textContent).toContain('水平');
    act(() => { modeToggle.click(); });
    await settle();
    expect(byTestId(mounted.container, 'world-page')?.dataset['mode']).toBe('change');
    expect(modeToggle.textContent).toContain('年度变化');
    expect(byTestId(mounted.container, 'world-globe-canvas')?.getAttribute('aria-label')).toContain('变化 · 人均国内生产总值');
    expect(ticks()).toEqual(['−12.3%', '0%', '+12.3%']);
    expect(modeToggle.getAttribute('aria-pressed')).toBe('true');
    expect(byTestId(mounted.container, 'world-legend')?.textContent).toContain('较上期变化');

    act(() => { byTestId(mounted.container, 'world-lens-trigger')!.click(); });
    act(() => { byTestId(mounted.container, 'world-lens-health')!.click(); });
    await settle();
    expect(byTestId(mounted.container, 'world-page')?.dataset['indicator']).toBe('SH.DYN.MORT');
    expect(byTestId(mounted.container, 'world-toolbar')?.textContent).toContain('5 岁以下儿童死亡率');

    act(() => { byTestId(mounted.container, 'world-year-prev')!.click(); });
    await settle();
    expect(byTestId(mounted.container, 'world-year-label')?.textContent).toBe('2023');
    expect(byTestId(mounted.container, 'world-page')?.dataset['mode']).toBe('change');
    act(() => { byTestId(mounted.container, 'world-year-next')!.click(); });
    await settle();
    expect(byTestId(mounted.container, 'world-year-label')?.textContent).toBe('2024');
    act(() => { byTestId(mounted.container, 'world-year-latest')!.click(); });
    await settle();
    expect(byTestId(mounted.container, 'world-year-label')?.textContent).toBe('最新可用');
    mounted.unmount();
  });

  it('指标选择器展开当前议题的指标，选中后切换并收起', async () => {
    const mounted = mount(
      <WorldPage autoTour={false} data={worldData().api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />,
    );
    await settle();
    expect(byTestId(mounted.container, 'world-metric-menu')).toBeNull();
    act(() => { byTestId(mounted.container, 'world-metric-trigger')!.click(); });
    expect(byTestId(mounted.container, 'world-metric-menu')).not.toBeNull();
    const option = byTestId(mounted.container, 'world-metric-NY.GDP.PCAP.PP.CD');
    expect(option).not.toBeNull();
    act(() => { option!.click(); });
    await settle();
    expect(byTestId(mounted.container, 'world-page')?.dataset['indicator']).toBe('NY.GDP.PCAP.PP.CD');
    expect(byTestId(mounted.container, 'world-metric-menu')).toBeNull();
    expect(byTestId(mounted.container, 'world-metric-trigger')?.textContent).toContain('购买力平价');
    mounted.unmount();
  });

  it('数据面板从图例打开，面板内 dismiss 关闭；打开其它面板会联动收起', async () => {
    const mounted = mount(
      <WorldPage autoTour={false} data={worldData().api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />,
    );
    await settle();
    const page = byTestId(mounted.container, 'world-page')!;
    const toggle = byTestId(mounted.container, 'world-deck-toggle')!;
    expect(page.dataset['deckOpen']).toBe('false');
    expect(byTestId(mounted.container, 'world-side')?.getAttribute('aria-hidden')).toBe('true');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(mounted.container.querySelector('.dsh-invest-world-header-tools [data-testid="world-deck-toggle"]')).toBeNull();

    act(() => { toggle.click(); });
    expect(page.dataset['deckOpen']).toBe('true');
    expect(byTestId(mounted.container, 'world-side')?.getAttribute('aria-hidden')).toBe('false');
    expect(byTestId(mounted.container, 'world-deck-toggle')).toBeNull();
    expect(byTestId(mounted.container, 'world-overview-stats')).not.toBeNull();
    const dismiss = byTestId(mounted.container, 'world-side-dismiss')!;
    expect(dismiss.closest('[data-testid="world-side"]')).not.toBeNull();

    act(() => { dismiss.click(); });
    expect(page.dataset['deckOpen']).toBe('false');
    act(() => { byTestId(mounted.container, 'world-rank-top-CHN')!.click(); });
    await settle();
    expect(page.dataset['deckOpen']).toBe('true');
    expect(byTestId(mounted.container, 'world-dossier')).not.toBeNull();

    act(() => { byTestId(mounted.container, 'world-lens-trigger')!.click(); });
    expect(byTestId(mounted.container, 'world-lens-menu')).not.toBeNull();
    expect(page.dataset['deckOpen']).toBe('false');
    act(() => { byTestId(mounted.container, 'world-deck-toggle')!.click(); });
    expect(page.dataset['deckOpen']).toBe('true');
    expect(byTestId(mounted.container, 'world-lens-menu')).toBeNull();
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(page.dataset['deckOpen']).toBe('false');
    mounted.unmount();
  });

  it('表格按方向过滤并保留全球名次，升降序都把没有上期的国家放到最后', async () => {
    const { api } = worldData();
    const subscribe = api.scene.subscribe;
    api.scene.subscribe = (id, params, onData, ...rest) => subscribe(id, params, event => {
      if (id !== 'world:snapshot') return onData(event);
      const snapshot = event.data as SnapshotPayload;
      const rows = snapshot.rows.map(row => ({
        ...row, changePct: row.id === 'USA' ? null : row.id === 'CHN' ? -5 : 8,
      }));
      onData({ ...event, data: { ...snapshot, rows } });
    }, ...rest);
    const mounted = mount(<WorldPage autoTour={false} data={api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />);
    const click = (id: string) => act(() => { byTestId(mounted.container, id)!.click(); });
    const order = () => mounted.queryAll('tbody tr').map(row => row.getAttribute('data-country-id'));
    try {
      await settle();
      click('world-table-toggle');
      click('world-sort-value');
      expect(order()).toEqual(['IND', 'CHN', 'USA']);
      click('world-sort-change');
      expect(order()).toEqual(['IND', 'CHN', 'USA']);
      click('world-sort-change');
      expect(order()).toEqual(['CHN', 'IND', 'USA']);
      const tabs = mounted.queryAll('.dsh-invest-world-table-filter [role="tab"]') as HTMLButtonElement[];
      act(() => { tabs[2]!.click(); });
      expect(order()).toEqual(['CHN']);
      expect(mounted.query('.dsh-invest-world-country-rank')?.textContent).toBe('2');
      act(() => { tabs[1]!.click(); });
      expect(order()).toEqual(['IND']);
      expect(mounted.query('.dsh-invest-world-country-rank')?.textContent).toBe('3');
    } finally { mounted.unmount(); }
  });

  it('滚动结束后恢复指针所在行的预览，键盘焦点可切换和打开档案', async () => {
    vi.useFakeTimers();
    const mounted = mount(<WorldPage autoTour={false} data={worldData().api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />);
    try {
      await settle();
      act(() => { byTestId(mounted.container, 'world-table-toggle')!.click(); });
      const page = byTestId(mounted.container, 'world-page')!;
      const scroll = mounted.query('.dsh-invest-world-table-scroll')!;
      const usa = byTestId(mounted.container, 'world-table-row-USA')!;
      const china = byTestId(mounted.container, 'world-table-row-CHN')!;
      act(() => { usa.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })); });
      act(() => { scroll.dispatchEvent(new Event('scroll')); });
      expect(page.dataset['previewCountry']).toBe('');
      await act(async () => { await vi.advanceTimersByTimeAsync(150); });
      expect(page.dataset['previewCountry']).toBe('USA');
      act(() => { china.focus(); });
      expect(page.dataset['previewCountry']).toBe('CHN');
      act(() => { china.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
      expect(page.dataset['selectedCountry']).toBe('CHN');
      expect(page.dataset['panelKind']).toBe('data');
    } finally { mounted.unmount(); vi.useRealTimers(); }
  });

  it('触摸上滑展开，只有从列表顶部开始的下拉才恢复半屏', async () => {
    const { api } = worldData();
    const mounted = mount(<WorldPage autoTour={false} data={api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />);
    try {
      await settle();
      act(() => { byTestId(mounted.container, 'world-table-toggle')!.click(); });
      const panel = byTestId(mounted.container, 'world-side')!;
      const scroll = mounted.query('.dsh-invest-world-table-scroll')!;
      Object.defineProperty(mounted.query('.dsh-invest-world-grip')!, 'offsetHeight', { value: 20 });
      const touch = (name: string, clientY: number) => act(() => {
        scroll.dispatchEvent(Object.assign(new Event(name, { bubbles: true }), { touches: [{ clientY }] }));
      });
      touch('touchstart', 140);
      touch('touchmove', 60);
      expect(panel.dataset['expanded']).toBe('true');
      scroll.scrollTop = 80;
      touch('touchstart', 140);
      scroll.scrollTop = 0;
      touch('touchmove', 250);
      expect(panel.dataset['expanded']).toBe('true');
      touch('touchstart', 140);
      touch('touchmove', 220);
      expect(panel.dataset['expanded']).toBe('false');
    } finally { mounted.unmount(); }
  });

  it('国家数据表：图例打开，悬停一行联动定位与悬停详情，点击进入国家档案', async () => {
    const mounted = mount(
      <WorldPage autoTour={false} data={worldData().api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />,
    );
    await settle();
    const page = byTestId(mounted.container, 'world-page')!;
    expect(page.dataset['panelKind']).toBe('');
    expect(byTestId(mounted.container, 'world-table-panel')).toBeNull();

    act(() => { byTestId(mounted.container, 'world-table-toggle')!.click(); });
    await settle();
    expect(page.dataset['panelKind']).toBe('table');
    expect(page.dataset['deckOpen']).toBe('true');
    expect(byTestId(mounted.container, 'world-table-toggle')).toBeNull();
    const panel = byTestId(mounted.container, 'world-table-panel')!;
    expect(panel.textContent).toContain('国家数据表');
    expect(panel.textContent).toContain('人均国内生产总值');
    expect(panel.textContent).toContain('3 个国家 / 地区');

    const rows = mounted.queryAll('[data-testid^="world-table-row-"]');
    expect(rows.map((row) => row.getAttribute('data-country-id'))).toEqual(['USA', 'CHN', 'IND']);
    expect(rows[0]?.textContent).toContain('美国');
    expect(rows[0]?.textContent).toContain('$85,000');

    const usa = byTestId(mounted.container, 'world-table-row-USA')!;
    act(() => { usa.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget: null })); });
    await settle();
    expect(page.dataset['previewCountry']).toBe('USA');
    expect(usa.className).toContain('is-active');
    expect((mounted.query('.dsh-invest-world-legend-bar i') as HTMLElement | null)?.style.left).toBe('100%');
    expect(byTestId(mounted.container, 'world-hover-card')?.textContent).toContain('美国');
    expect(byTestId(mounted.container, 'world-hover-card')?.textContent).toContain('发展画像');

    const scroll = mounted.query('.dsh-invest-world-table-scroll')!;
    act(() => { scroll.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body })); });
    expect(page.dataset['previewCountry']).toBe('');
    expect(byTestId(mounted.container, 'world-hover-card')).toBeNull();

    act(() => { usa.click(); });
    await settle();
    expect(page.dataset['selectedCountry']).toBe('USA');
    expect(page.dataset['panelKind']).toBe('data');
    expect(byTestId(mounted.container, 'world-dossier')).not.toBeNull();
    expect(byTestId(mounted.container, 'world-table-panel')).toBeNull();
    mounted.unmount();
  });

  it('巡游首屏不请求上次保存的指标，只预取下一幕，滚动卡片打开数据面板', async () => {
    vi.useFakeTimers();
    const data = worldData();
    const mounted = mount(<WorldPage data={data.api} t={translatorFor('zh')} locale="zh"
      storage={memoryStorage({ indicator: 'SP.DYN.LE00.IN', year: '2020' })} />);
    try {
      await settle();
      expect(data.countOf('world:snapshot')).toBe(1);
      expect(data.lastParamsOf('world:snapshot')?.['indicator']).toBe('NY.GDP.PCAP.CD');
      await act(async () => { await vi.advanceTimersByTimeAsync(450); });
      expect(data.countOf('world:snapshot')).toBe(2);
      const next = data.lastParamsOf('world:snapshot')?.['indicator'];
      expect(next).not.toBe('NY.GDP.PCAP.CD');
      act(() => { byTestId(mounted.container, 'world-tour-next')!.click(); });
      expect(byTestId(mounted.container, 'world-page')?.dataset['indicator']).toBe(next);
      const tour = byTestId(mounted.container, 'world-tour')!;
      act(() => { tour.dispatchEvent(new WheelEvent('wheel', { deltaY: 70, bubbles: true })); });
      expect(byTestId(mounted.container, 'world-page')?.dataset['panelKind']).toBe('data');
      expect(byTestId(mounted.container, 'world-tour')).toBeNull();
    } finally { mounted.unmount(); vi.useRealTimers(); }
  });

  it('默认自动播放：随机下一幕可回看，前进时保持原有顺序', async () => {
    const mounted = mount(
      <WorldPage data={worldData().api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />,
    );
    await settle();
    await settle();
    const page = byTestId(mounted.container, 'world-page')!;
    expect(page.dataset['tourActive']).toBe('true');
    expect(page.dataset['indicator']).toBe('NY.GDP.PCAP.CD');
    expect(byTestId(mounted.container, 'world-tour')?.dataset['scene']).toBe('world-gdp');

    act(() => { byTestId(mounted.container, 'world-tour-next')!.click(); });
    await settle();
    await settle();
    expect(page.dataset['tourActive']).toBe('true');
    const next = byTestId(mounted.container, 'world-tour')?.dataset['scene'];
    const metric = page.dataset['indicator'];
    expect(metric).not.toBe('NY.GDP.PCAP.CD');
    expect(next).not.toBe('world-gdp');
    act(() => { byTestId(mounted.container, 'world-tour-prev')!.click(); });
    expect(page.dataset['indicator']).toBe('NY.GDP.PCAP.CD');
    act(() => { byTestId(mounted.container, 'world-tour-next')!.click(); });
    expect(page.dataset['indicator']).toBe(metric);
    expect(byTestId(mounted.container, 'world-tour')?.dataset['scene']).toBe(next);

    act(() => { byTestId(mounted.container, 'world-tour-head-toggle')!.click(); });
    expect(page.dataset['tourMode']).toBe('paused');
    act(() => { byTestId(mounted.container, 'world-lens-trigger')!.click(); });
    act(() => { byTestId(mounted.container, 'world-lens-health')!.click(); });
    expect(page.dataset['tourActive']).toBe('false');
    expect(byTestId(mounted.container, 'world-tour')).toBeNull();
    mounted.unmount();
  });

  it('国家搜索选中美国，进入美国档案', async () => {
    const mounted = mount(
      <WorldPage autoTour={false} data={worldData().api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />,
    );
    await settle();
    const input = byTestId(mounted.container, 'world-country-search') as HTMLInputElement;
    act(() => { input.focus(); });
    typeInto(input, 'United');
    await settle();
    const result = byTestId(mounted.container, 'world-country-result-USA');
    expect(result).not.toBeNull();
    act(() => { result!.click(); });
    await settle();
    await settle();
    expect(byTestId(mounted.container, 'world-page')?.dataset['selectedCountry']).toBe('USA');
    expect(byTestId(mounted.container, 'world-dossier')?.textContent).toContain('美国');
    mounted.unmount();
  });

  it('全量指标搜索：防抖后返回 WDI 结果并切换到该指标', async () => {
    const data = worldData();
    const onSelect = vi.fn();
    const { IndicatorSearch } = await import('../../src/client/components/indicator-search.tsx');
    const mounted = mount(
      <IndicatorSearch data={data.api} t={translatorFor('zh')} locale="zh" onSelect={onSelect} />,
    );
    const input = byTestId(mounted.container, 'world-indicator-search') as HTMLInputElement;
    act(() => { input.focus(); });
    typeInto(input, 'gdp');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 330)); });
    await settle();
    const result = byTestId(mounted.container, 'world-indicator-result-NY.GDP.PCAP.CD');
    expect(result).not.toBeNull();
    act(() => { result!.click(); });
    expect(onSelect).toHaveBeenCalledWith('NY.GDP.PCAP.CD', 'GDP per capita (current US$)');
    mounted.unmount();
  });

  it('预置两个对比国家：对照表出现；AI 按钮把当前选择交给宿主的新对话入口', async () => {
    const askAi = vi.fn((_prompt: string) => true);
    const data = worldData();
    const mounted = mount(
      <WorldPage autoTour={false}
        data={data.api}
        t={translatorFor('zh')}
        locale="zh"
        storage={memoryStorage({ selectedCountry: 'CHN', compare: ['CHN', 'USA'] })}
        askAi={askAi}
      />,
    );
    await settle();
    await settle();
    expect(byTestId(mounted.container, 'world-compare')).not.toBeNull();
    expect(byTestId(mounted.container, 'world-compare')?.textContent).toContain('中国');
    expect(byTestId(mounted.container, 'world-compare')?.textContent).toContain('美国');
    expect(byTestId(mounted.container, 'world-compare-row-NY.GDP.PCAP.PP.CD')).not.toBeNull();

    act(() => { byTestId(mounted.container, 'world-ai-country')!.click(); });
    await settle();
    expect(askAi).toHaveBeenCalledTimes(1);
    const prompt = askAi.mock.calls[0]?.[0] ?? '';
    expect(prompt).toContain('中国');
    expect(prompt).toContain('人均国内生产总值');
    expect(prompt).toContain('世界银行');
    expect(byTestId(mounted.container, 'world-ai')?.textContent).toContain('已在新对话中填入提示词');
    mounted.unmount();
  });

  it('旧核心没有配色服务时跟随宿主根标记', async () => {
    applyColorScheme('cn', document.documentElement);
    const mounted = mount(
      <WorldPage autoTour={false} data={worldData().api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />,
    );
    await settle();
    expect(byTestId(mounted.container, 'world-page')?.dataset['colorScheme']).toBe('cn');
    await act(async () => { applyColorScheme('intl', document.documentElement); });
    await settle();
    expect(byTestId(mounted.container, 'world-page')?.dataset['colorScheme']).toBe('intl');
    mounted.unmount();
    await settle();
    act(() => { applyColorScheme('cn', document.documentElement); });
  });

  it('页面栈实例自带一条返回入口，一级导航实例没有', async () => {
    const close = vi.fn();
    const inStack = mount(
      <WorldPage autoTour={false}
        data={worldData().api}
        t={translatorFor('zh')}
        locale="zh"
        storage={memoryStorage()}
        onCloseStack={close}
      />,
    );
    await settle();
    const back = inStack.query('.dsh-invest-world-stack-back') as HTMLButtonElement | null;
    expect(back).not.toBeNull();
    act(() => { back!.click(); });
    expect(close).toHaveBeenCalledTimes(1);
    inStack.unmount();

    const inNav = mount(
      <WorldPage autoTour={false} data={worldData().api} t={translatorFor('zh')} locale="zh" storage={memoryStorage()} />,
    );
    await settle();
    expect(inNav.query('.dsh-invest-world-stack-back')).toBeNull();
    inNav.unmount();
  });
});
