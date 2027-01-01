import { expect, it, vi } from 'vitest';
import { Card, Section, SectionBody } from '../../src/client/components/modules/shared.tsx';
import { DICT_ZH, fallbackTranslate, type DictKey, type Translate } from '../../src/client/i18n.ts';
import type { DatasetState } from '../../src/client/use-dataset.ts';
import { CardMenuContext } from '../../src/client/components/card-menu.tsx';
import { flush, mount } from './helpers/kit.ts';

const tZh: Translate = key => DICT_ZH[key as DictKey] ?? key;
const retry = () => {};
const cached: DatasetState<number> = {
  status: 'ready', value: 2, source: 'tencent:index-closes', stale: true, cached: true, asOf: 1, retry,
};

it('同卡比较数据按来源去重，移除一条后另一条仍显示，最后一条失效后清空', () => {
  const render = (state: DatasetState<number>, compare: boolean) => (
    <Section kind="overview" title="Overview">
      <SectionBody t={tZh} closed={false} state={state}>{value => value}</SectionBody>
      {compare && <Card module="second" title="Second" t={tZh}>
        <SectionBody t={tZh} closed={false} state={cached}>{value => value}</SectionBody>
      </Card>}
    </Section>
  );
  const view = mount(render(cached, true));
  try {
    const labels = () => view.queryAll('[data-source]').map(el => el.textContent);
    expect(labels()).toEqual(['腾讯财经']);
    view.rerender(render(cached, false));
    expect(labels()).toEqual(['腾讯财经']);
    view.rerender(render({ status: 'error', code: 'down', message: 'Down', retry }, false));
    expect(labels()).toEqual([]);
  } finally {
    view.unmount();
  }
});

it('独立榜单标题按语言显示实际来源，未知来源保留提供方标识', () => {
  const render = (t: Translate, source = cached.source!) => (
    <Card module="ranking" title="Ranking" t={t}>
      <SectionBody t={t} closed={false} state={{ ...cached, source }}>{value => value}</SectionBody>
    </Card>
  );
  const view = mount(render(fallbackTranslate));
  try {
    const label = () => view.query('.dsh-invest-market-card-head [data-source]');
    expect(label()?.textContent).toBe('Tencent Finance');
    view.rerender(render(tZh));
    expect(label()?.textContent).toBe('腾讯财经');
    view.rerender(render(tZh, 'custom:ranking'));
    expect(label()?.textContent).toBe('custom');
    expect(label()?.getAttribute('data-source')).toBe('custom:ranking');
  } finally {
    view.unmount();
  }
});

it('多场景卡片只切换指定场景，合并相同请求，缺 Key 的选项只打开对应席位的设置', async () => {
  const choices = vi.fn(async () => ({
    mode: 'auto' as const, pinned: null,
    candidates: [
      { source: 'sina:quotes', status: 'available' as const },
      { source: 'yahoo:quotes', status: 'unsupported' as const },
      { source: 'tushare:quotes', status: 'unconfigured' as const, providerId: 'tushare' },
    ],
  }));
  const setPinned = vi.fn(async () => {});
  const open = vi.fn();
  const context = {
    t: tZh, locale: 'zh', seat: 'main' as const, sceneSelection: { choices, setPinned },
    preferences: { open, close: vi.fn(), getSnapshot: vi.fn(), subscribe: vi.fn() },
  };
  const request = { scene: 'market:first', key: '{"symbol":"A"}', source: cached.source };
  const state = { ...cached, requests: [request, request, { ...request, key: '{"symbol":"B"}' },
    { ...request, scene: 'market:second', key: '{}' }] };
  const view = mount(<CardMenuContext.Provider value={context}>
    <Section kind="overview" title="Overview">
      <SectionBody t={tZh} closed={false} state={state}>{value => value}</SectionBody>
    </Section>
  </CardMenuContext.Provider>);
  const item = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('[role=menuitem]')]
    .find(button => button.textContent?.includes(text))!;
  const openMenu = () => flush(() => (view.query('button[data-source]') as HTMLButtonElement).click());
  try {
    await openMenu();
    expect(choices).not.toHaveBeenCalled();
    await flush(() => item('market:first').click());
    expect(choices).toHaveBeenCalledWith('market:first', [{ symbol: 'A' }, { symbol: 'B' }]);
    expect(item('不支持当前参数').disabled).toBe(true);
    await flush(() => item('新浪财经').click());
    expect(setPinned).toHaveBeenCalledExactlyOnceWith('market:first', 'sina:quotes');
    await openMenu();
    await flush(() => item('market:second').click());
    await flush(() => item('添加 Key').click());
    expect(open).toHaveBeenCalledWith('providers', 'main', 'tushare');
    expect(setPinned).toHaveBeenCalledTimes(1);
  } finally { view.unmount(); }
});

it('缺凭据时长按可打开菜单，滑动不触发，长按松手不会误点行情行', async () => {
  vi.useFakeTimers();
  const choices = vi.fn(async () => ({ mode: 'auto' as const, pinned: null, candidates: [] }));
  const click = vi.fn();
  const state = { status: 'unconfigured' as const, retry, requests: [{ scene: 'market:quotes', key: '{}' }] };
  const view = mount(<CardMenuContext.Provider value={{
    t: tZh, locale: 'zh', sceneSelection: { choices, setPinned: vi.fn() },
    preferences: { open: vi.fn(), close: vi.fn(), getSnapshot: vi.fn(), subscribe: vi.fn() },
  }}>
    <Section kind="group" title="Group"><Section kind="test" title="Test">
      <button type="button" className="row" onClick={click}>Row</button>
      <SectionBody t={tZh} closed={false} state={state}>{() => null}</SectionBody>
    </Section></Section>
  </CardMenuContext.Provider>);
  const row = view.query('.row') as HTMLButtonElement;
  const touch = (type: string, clientX: number) => {
    const event = new MouseEvent(type, { bubbles: true, clientX });
    row.dispatchEvent(Object.assign(event, { pointerType: 'touch', isPrimary: true }));
  };
  try {
    expect(view.query('[aria-haspopup="menu"]')?.textContent).toBe('未配置');
    await flush(() => {
      touch('pointerdown', 4);
      touch('pointermove', 30);
      vi.advanceTimersByTime(600);
      touch('pointerup', 30);
    });
    expect(document.querySelector('[role=menu]')).toBeNull();
    choices.mockClear();
    await flush(() => {
      touch('pointerdown', 4);
      vi.advanceTimersByTime(600);
      touch('pointerup', 4);
      row.click();
    });
    expect(choices).toHaveBeenCalledExactlyOnceWith('market:quotes', [{}]);
    expect(document.querySelectorAll('[role=menu]')).toHaveLength(1);
    expect(click).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    vi.useRealTimers();
  }
});

it('缺凭据时合并同源配置入口，仅列出覆盖当前参数的来源，收到新帧后恢复', async () => {
  const choices = vi.fn(async () => ({
    mode: 'auto' as const, pinned: null,
    candidates: [
      { source: 'tushare:index', status: 'unconfigured' as const, providerId: 'tushare' },
      { source: 'tushare:other', status: 'unconfigured' as const, providerId: 'tushare' },
      { source: 'lixinger:index', status: 'unconfigured' as const, providerId: 'lixinger' },
      { source: 'yahoo:index', status: 'unsupported' as const },
    ],
  }));
  const open = vi.fn();
  const context = {
    t: fallbackTranslate, locale: 'en', seat: 'main' as const, sceneSelection: { choices, setPinned: vi.fn() },
    preferences: { open, close: vi.fn(), getSnapshot: vi.fn(), subscribe: vi.fn() },
  };
  const render = (state: DatasetState<number>) => <CardMenuContext.Provider value={context}>
    <Section kind="test" title="Test">
      <SectionBody t={fallbackTranslate} closed={false} state={state}>{value => 'Value ' + value}</SectionBody>
    </Section>
  </CardMenuContext.Provider>;
  const request = { scene: 'market:index-valuation', key: '{"index":"000300"}' };
  const view = mount(render({ status: 'unconfigured', requests: [request, request], retry }));
  try {
    await flush();
    const buttons = view.queryAll('.dsh-invest-market-source-setup button');
    expect(buttons).toHaveLength(2);
    expect(buttons[0]?.textContent).toContain('TuShare');
    expect(choices).toHaveBeenCalledExactlyOnceWith(request.scene, [{ index: '000300' }]);
    await flush(() => (buttons[1] as HTMLButtonElement).click());
    expect(open).toHaveBeenCalledExactlyOnceWith('providers', 'main', 'lixinger');
    view.rerender(render(cached));
    expect(view.query('.dsh-invest-market-source-setup')).toBeNull();
    expect(view.text()).toContain('Value 2');
  } finally { view.unmount(); }
});

it('多组旧数据只在标题栏显示一次状态，重试覆盖所有失效订阅并保留来源', async () => {
  const retryFirst = vi.fn();
  const retrySecond = vi.fn();
  const frame = (retry: () => void, key: string) => ({
    ...cached, retry, requests: [{ scene: 'market:index-closes', key, source: cached.source! }],
  });
  const view = mount(<CardMenuContext.Provider value={{ t: tZh, locale: 'zh' }}>
    <Section kind="test" title="Test">
      <SectionBody state={frame(retryFirst, '{}')} t={tZh} closed={false}>{() => null}</SectionBody>
      <SectionBody state={frame(retrySecond, '{"limit":2}')} t={tZh} closed={false}>{() => null}</SectionBody>
    </Section>
  </CardMenuContext.Provider>);
  try {
    expect(view.queryAll('.dsh-invest-market-card-meta .is-cached')).toHaveLength(1);
    expect(view.query('.dsh-invest-market-chips + [data-source]')?.textContent).toBe('腾讯财经');
    await flush(() => (view.query('.dsh-invest-market-chips button') as HTMLButtonElement).click());
    expect(retryFirst).toHaveBeenCalledTimes(1);
    expect(retrySecond).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
  }
});
