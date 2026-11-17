/**
 * 资产表面:加载态、汇总、账户/策略切换、持仓、对账与可重试失败。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { AssetSurface } from '../../src/client/components/asset-surface.tsx';
import { createLocaleSource, DICT_EN } from '../../src/client/i18n.ts';
import { createAssetSettings } from '../../src/client/settings.ts';
import { DEFAULT_PREFS } from '../../src/shared/prefs.ts';
import { BODY_WIRE } from './helpers/fixtures.ts';
import { flush, mount, settle, type Mounted } from './helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** 一个已同步的偏好 store。 */
function readySettings(overrides: Partial<typeof DEFAULT_PREFS> = {}) {
  const store = createAssetSettings();
  store.attach({
    getSnapshot: () => ({ status: 'ready', writable: true, value: { ...DEFAULT_PREFS, ...overrides } }),
    subscribe: () => () => undefined,
    set: async () => undefined,
  });
  return store;
}

/** 一个成功响应。 */
function okFetch(body: unknown = BODY_WIRE) {
  return vi.fn(async () => ({ ok: true, status: 200, json: async () => body }));
}

/** 挂载资产表面。 */
function render(fetcher: ReturnType<typeof okFetch> | ((input: string, init?: unknown) => Promise<unknown>), settings = readySettings()) {
  mounted = mount(createElement(AssetSurface, {
    localeSource: createLocaleSource(),
    settings,
    visible: true,
    sessionId: 'session-1',
    workspace: '/work/demo',
    fetcher: fetcher as never,
  }));
  return mounted;
}

describe('加载与汇总', () => {
  it('先画加载态,不把空白或 0 当成默认值', () => {
    // 永不落定的请求:这个用例只关心「还没读到」这一帧。
    const fetcher = (() => new Promise(() => undefined)) as never;
    const view = render(fetcher);
    const text = view.text();
    expect(text).toContain(DICT_EN['asset.loading']);
    // 还没读到数据时不能画「这个分类下还没有组合」,也不能把 0 画成当前值。
    expect(text).not.toContain(DICT_EN['asset.emptySlice']);
    expect(text).not.toContain('$0.00');
  });

  it('读到数据后显示账户汇总与组合卡', async () => {
    const view = render(okFetch());
    await settle();
    const text = view.text();
    expect(text).toContain(DICT_EN['asset.kpi.equity']);
    expect(text).toContain('$10,500.00');
    expect(text).toContain('$500.00');
    expect(text).toContain('+$700.00');
    expect(text).toContain('Paper · Main');
    expect(text).toContain('BTC/USDT');
    expect(text).not.toContain(DICT_EN['asset.loading']);
  });

  it('点持仓标的把 instrumentId 交给核心详情入口', async () => {
    const onOpenInstrument = vi.fn();
    mounted = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      fetcher: okFetch() as never,
      onOpenInstrument,
    }));
    await settle();
    const button = mounted.query('.dsh-invest-asset-symbol-button') as HTMLElement | null;
    expect(button).not.toBeNull();
    await flush(() => { button?.click(); });
    expect(onOpenInstrument).toHaveBeenCalledWith(button?.textContent);
  });

  it('账户卡片与持仓表都画出来', async () => {
    const view = render(okFetch());
    await settle();
    expect(view.queryAll('.dsh-invest-asset-card')).toHaveLength(1);
    expect(view.queryAll('.dsh-invest-asset-position')).toHaveLength(2);
    expect(view.text()).toContain('ETH/USDT');
    // 窄屏卡片模式用 data-label 显示字段名;桌面表格里它不显示。
    const first = view.query('.dsh-invest-asset-position');
    expect(first?.querySelector('td[data-label="Qty"]')?.textContent).toContain('0.1');
    expect(first?.querySelector('td[data-label="Unrealized"]')).not.toBeNull();
  });

  it('对账差额只画有差额的行', async () => {
    const view = render(okFetch());
    await settle();
    const recon = view.query('.dsh-invest-asset-recon');
    expect(recon).not.toBeNull();
    expect(recon?.textContent).toContain('ETH/USDT');
    expect(recon?.textContent).not.toContain('BTC/USDT');
  });

  it('设置关掉对账时整块不画', async () => {
    const view = render(okFetch(), readySettings({ showReconciliation: false }));
    await settle();
    expect(view.query('.dsh-invest-asset-recon')).toBeNull();
  });
});

describe('账户 / 策略切换', () => {
  it('切到策略后汇总不再声称权益/现金,显示策略持仓', async () => {
    const view = render(okFetch());
    await settle();
    const strategyTab = view.queryAll('[role="tab"]').find((tab) => tab.textContent?.includes(DICT_EN['asset.slice.strategy']));
    expect(strategyTab).toBeDefined();
    await flush(() => { (strategyTab as HTMLElement).click(); });
    const text = view.text();
    expect(text).toContain('BTC 动量');
    expect(text).toContain('SOL/USDT');
    expect(text).toContain(DICT_EN['asset.kpi.gross']);
    expect(text).not.toContain(DICT_EN['asset.kpi.equity']);
  });

  it('空分类给可断言的空态,而不是一块空白', async () => {
    const view = render(okFetch({ portfolios: [BODY_WIRE.portfolios[0]], failures: [] }));
    await settle();
    const strategyTab = view.queryAll('[role="tab"]').find((tab) => tab.textContent?.includes(DICT_EN['asset.slice.strategy']));
    await flush(() => { (strategyTab as HTMLElement).click(); });
    expect(view.text()).toContain(DICT_EN['asset.emptySlice']);
  });
});

describe('失败与重试', () => {
  it('503 说清「宿主没有接交易运行时」并给重试', async () => {
    const fetcher = vi.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({ code: 'not-implemented', message: '这个部署没有接交易运行时。' }),
    }));
    const view = render(fetcher as never);
    await settle();
    expect(view.text()).toContain('这个部署没有接交易运行时。');
    expect(view.text()).toContain(DICT_EN['asset.retry']);
  });

  it('重试按钮重新发请求;成功后失败横幅消失', async () => {
    let fail = true;
    const fetcher = vi.fn(async () => (fail
      ? { ok: false, status: 503, json: async () => ({ code: 'not-implemented', message: '暂时不可用。' }) }
      : { ok: true, status: 200, json: async () => BODY_WIRE }));
    const view = render(fetcher as never);
    await settle();
    expect(view.text()).toContain('暂时不可用。');
    fail = false;
    const retry = view.queryAll('button').find((button) => button.textContent?.includes(DICT_EN['asset.retry']));
    await flush(() => { (retry as HTMLElement).click(); });
    await settle();
    expect(view.text()).not.toContain('暂时不可用。');
    expect(view.text()).toContain('Paper · Main');
  });

  it('宿主 failure 列表逐条显示,不吞掉', async () => {
    const view = render(okFetch());
    await settle();
    expect(view.text()).toContain('账户快照读不到');
  });

  it('空组合给一句空态与去策略页的提示', async () => {
    const view = render(okFetch({ portfolios: [], failures: [] }));
    await settle();
    expect(view.text()).toContain(DICT_EN['asset.empty']);
    expect(view.text()).toContain(DICT_EN['asset.emptyHint']);
  });
});

describe('刷新', () => {
  it('手动刷新重新取数并通知调用方', async () => {
    const fetcher = okFetch();
    const onNotify = vi.fn();
    mounted = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      fetcher: fetcher as never,
      onNotify,
    }));
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);
    const refresh = mounted.queryAll('button').find((button) => button.getAttribute('aria-label') === DICT_EN['asset.refresh']);
    await flush(() => { (refresh as HTMLElement).click(); });
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(onNotify).toHaveBeenCalled();
  });
});
