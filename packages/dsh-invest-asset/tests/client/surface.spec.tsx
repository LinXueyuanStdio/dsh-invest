/**
 * 资产表面:加载态、hero、构成带、账户/策略切换、组合账目、对账与可重试失败。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { instrumentRefKey } from 'dsh-invest/identity';
import { createElement } from 'react';
import { PositionCardFrame, registerExecutorUi } from 'dsh-invest-executor-ui';
import { AssetSurface } from '../../src/client/components/asset-surface.tsx';
import { RECON_TTL_MS } from '../../src/client/components/warnings.tsx';
import { createLocaleSource, DICT_EN } from '../../src/client/i18n.ts';
import { createAssetSettings } from '../../src/client/settings.ts';
import { DEFAULT_PREFS } from '../../src/shared/prefs.ts';
import { writePortfolioCache } from '../../src/client/portfolio-cache.ts';
import type { AssetError, AssetPortfolio, InvestPortfoliosApi, InvestQuotesApi, QuoteRowInput } from '../../src/client/types.ts';
import type { LiveSessionApi } from '../../src/client/live-session-api.ts';
import { ACCOUNT_WIRE, BODY, STRATEGY_WIRE, type PortfoliosFrameFixture } from './helpers/fixtures.ts';
import { flush, mount, settle, type Mounted } from './helpers/kit.ts';

let mounted: Mounted | undefined;

beforeEach(() => {
  // 缓存跨用例不该互相看见:这里是同一个 jsdom。
  window.localStorage.clear();
});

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

/** 一个可推送的组合订阅。 */
interface FakeApi {
  readonly api: InvestPortfoliosApi;
  /** 推一帧；没有参数时推当前帧。 */
  emit(frame?: PortfoliosFrameFixture, asOf?: number): void;
  readonly refreshes: number;
  readonly stops: number;
}

function fakeApi(initial: PortfoliosFrameFixture = BODY): FakeApi {
  let handlers: Parameters<InvestPortfoliosApi['subscribe']>[1] | undefined;
  let current = initial;
  let refreshes = 0;
  let stops = 0;
  const api: InvestPortfoliosApi = {
    subscribe(_options, next) {
      handlers = next;
      queueMicrotask(() => { next.onPortfolios(current, { asOf: 1_760_000_000_000 }); });
      return {
        stop: () => { stops += 1; },
        refresh: () => {
          refreshes += 1;
          queueMicrotask(() => { next.onPortfolios(current, { asOf: 1_760_000_000_000 }); });
        },
      };
    },
  };
  return {
    api,
    emit(frame = current, asOf = 1_760_000_000_000) {
      current = frame;
      handlers?.onPortfolios(frame, { asOf });
    },
    get refreshes() { return refreshes; },
    get stops() { return stops; },
  };
}

/** 只接上订阅、永远不推帧。 */
function silentApi(): FakeApi {
  let refreshes = 0;
  let stops = 0;
  return {
    api: {
      subscribe() {
        return { stop: () => { stops += 1; }, refresh: () => { refreshes += 1; } };
      },
    },
    emit() {},
    get refreshes() { return refreshes; },
    get stops() { return stops; },
  };
}

/** 第一次推错误，刷新后推成功。 */
function retryApi(error: AssetError, success: PortfoliosFrameFixture = BODY): FakeApi {
  let refreshes = 0;
  let stops = 0;
  const api: InvestPortfoliosApi = {
    subscribe(_options, handlers) {
      queueMicrotask(() => { handlers.onError?.(error.code, error.message); });
      return {
        stop: () => { stops += 1; },
        refresh: () => {
          refreshes += 1;
          queueMicrotask(() => { handlers.onPortfolios(success, { asOf: 1_760_000_000_000 }); });
        },
      };
    },
  };
  return {
    api,
    emit() {},
    get refreshes() { return refreshes; },
    get stops() { return stops; },
  };
}

/** 一条会被宿主判死的订阅。 */
function downApi(): { api: InvestPortfoliosApi; subscribes: () => number } {
  let count = 0;
  return {
    api: {
      subscribe(_options, handlers) {
        count += 1;
        queueMicrotask(() => { handlers.onStatus?.('down'); });
        return { stop: () => undefined, refresh: () => undefined };
      },
    },
    subscribes: () => count,
  };
}

/** 挂载资产表面。 */
function render(
  source: { readonly api: InvestPortfoliosApi } = fakeApi(),
  settings = readySettings(),
) {
  mounted = mount(createElement(AssetSurface, {
    localeSource: createLocaleSource(),
    settings,
    visible: true,
    portfolios: source.api,
    workspace: '/work/demo',
  }));
  return mounted;
}

/** 按文案找页签。 */
function tabOf(view: Mounted, label: string): HTMLElement {
  const tab = view.queryAll('[role="tab"]').find((one) => one.textContent?.includes(label));
  expect(tab).toBeDefined();
  return tab as HTMLElement;
}

describe('加载与 hero', () => {
  it('先画加载态,不把空白或 0 当成默认值', () => {
    // 订阅已接上、但一帧都没来:这个用例只关心「还没读到」这一帧。
    const view = render(silentApi());
    const text = view.text();
    expect(text).toContain(DICT_EN['asset.loading']);
    // 还没读到数据时不能画空态,也不能把 0 画成当前值。
    expect(text).not.toContain(DICT_EN['asset.empty.strategies.title']);
    expect(text).not.toContain('$0.00');
  });

  it('读到数据后显示权益 hero、现金副行与主标的', async () => {
    const view = render(fakeApi());
    await settle();
    const text = view.text();
    expect(text).toContain(DICT_EN['asset.hero.equity']);
    expect(text).toContain('$10,500.00');
    expect(text).toContain('$500.00');
    expect(text).toContain('+$700.00');
    expect(text).toContain('Paper · Main');
    expect(text).toContain('BTC/USDT');
    expect(text).not.toContain(DICT_EN['asset.loading']);
  });

  it('构成带按毛敞口算多空,并给出可读的 aria 文本', async () => {
    const view = render(fakeApi());
    await settle();
    const band = view.query('.dsh-invest-asset-band-track');
    expect(band?.getAttribute('role')).toBe('img');
    // 6500 多 / 2800 空 → 70% / 30%。
    expect(band?.getAttribute('aria-label')).toBe('Long 70%, short 30%');
    expect(view.text()).toContain('Long 70%');
    expect(view.text()).toContain('Short 30%');
  });

  it('集中度与敞口/权益都是派生数,分母写在标签上', async () => {
    const view = render(fakeApi());
    await settle();
    const stat = (label: string): string => (view.queryAll('.dsh-invest-asset-stat')
      .find((one) => one.textContent?.includes(label))?.textContent ?? '');
    expect(stat(DICT_EN['asset.stat.leverage'])).toContain('0.89×');
    const concentration = stat(DICT_EN['asset.stat.concentration']);
    expect(concentration).toContain('62%');
    expect(concentration).toContain('BTC/USDT');
  });

  it('只有一个组合时账目直接铺开,不出现要点的行', async () => {
    const view = render(fakeApi());
    await settle();
    expect(view.queryAll('.dsh-invest-asset-book-row')).toHaveLength(0);
    expect(view.queryAll('.dsh-invest-asset-position')).toHaveLength(2);
  });
});

describe('挂载时的缓存', () => {
  it('先画上次成功的那一帧,不空着等第一帧', () => {
    writePortfolioCache('/work/demo', {
      portfolios: BODY.portfolios,
      failures: BODY.failures,
      updatedAt: 1_760_000_000_000,
    });
    const view = render(silentApi());
    const text = view.text();
    expect(text).toContain('$10,500.00');
    expect(text).toContain('Paper · Main');
    expect(text).not.toContain(DICT_EN['asset.loading']);
    // 缓存只负责先画:读还在路上,刷新按钮仍然转。
    expect(view.query('.dsh-invest-asset-icon-button.is-refreshing')).not.toBeNull();
  });

  it('新帧写回缓存,下一次挂载先画它', async () => {
    const first = render(fakeApi());
    await settle();
    expect(first.text()).toContain('$10,500.00');
    first.unmount();
    mounted = undefined;

    const second = render(silentApi());
    expect(second.text()).toContain('$10,500.00');
    expect(second.text()).not.toContain(DICT_EN['asset.loading']);
  });

  it('缓存只有策略、真实帧只有账户时,真实帧把切片纠正一次', async () => {
    writePortfolioCache('/work/demo', {
      portfolios: [STRATEGY_WIRE],
      failures: [],
      updatedAt: 1_760_000_000_000,
    });
    const view = render(fakeApi({ portfolios: [ACCOUNT_WIRE], failures: [] }));
    // 缓存只负责先画。
    expect(view.text()).toContain('BTC 动量');
    await settle();
    expect(view.text()).toContain('Paper · Main');
    expect(view.text()).not.toContain('BTC 动量');
  });

  it('偏好那一侧后来有数据时,「已切到策略」的说明收回去', async () => {
    writePortfolioCache('/work/demo', {
      portfolios: [STRATEGY_WIRE],
      failures: [],
      updatedAt: 1_760_000_000_000,
    });
    const view = render(fakeApi());
    expect(view.text()).toContain(DICT_EN['asset.empty.switchedToStrategy']);
    await settle();
    expect(view.text()).not.toContain(DICT_EN['asset.empty.switchedToStrategy']);
    // 页面按设计不挪走:还停在策略。
    expect(view.text()).toContain('BTC 动量');
  });

  it('缓存的那一帧不是今天时,更新时刻带日期', () => {
    const threeDaysAgo = Date.now() - 3 * 24 * 60 * 60_000;
    writePortfolioCache('/work/demo', {
      portfolios: BODY.portfolios,
      failures: [],
      updatedAt: threeDaysAgo,
    });
    const view = render(silentApi());
    const header = view.query('.dsh-invest-asset-updated');
    expect(header?.textContent).toMatch(/\d{2}-\d{2} \d{2}:\d{2}/);
  });
});

describe('持仓账目', () => {
  it('持仓展示名称与代码，相同只显示一次，打开详情仍用原始标的', async () => {
    const onOpenInstrument = vi.fn();
    mounted = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      portfolios: fakeApi({
        portfolios: [{
          ...ACCOUNT_WIRE,
          positions: [
            { ...ACCOUNT_WIRE.positions[0], instrument: { venue: 'test', market: 'stock', ticker: '603667', name: '五洲新春' } },
            { ...ACCOUNT_WIRE.positions[1], instrument: { venue: 'test', market: 'etf', ticker: 'sh588950', name: 'sh588950' } },
          ],
        }],
        failures: [],
      }).api,
      workspace: '/work/demo',
      onOpenInstrument,
    }));
    await settle();
    const button = mounted.query('.dsh-invest-asset-symbol-button') as HTMLElement | null;
    expect(button?.textContent).toContain('五洲新春');
    expect(button?.textContent).toContain('603667');
    expect(mounted.queryAll('.dsh-invest-asset-symbol-button')[1]?.textContent).toBe('sh588950');
    await flush(() => { button?.click(); });
    expect(onOpenInstrument).toHaveBeenCalledWith({ venue: 'test', market: 'stock', ticker: '603667' });
  });

  it('四列 + 副行保住数量、均价与现价,权重带百分数与条', async () => {
    const view = render(fakeApi());
    await settle();
    const first = view.query('.dsh-invest-asset-position');
    expect(first?.querySelector('td[data-label="Market value"]')?.textContent).toContain('$6,500.00');
    expect(first?.querySelector('td[data-label="Weight"]')?.textContent).toContain('62%');
    expect(first?.querySelector('.dsh-invest-asset-weight-fill')).not.toBeNull();
    expect(first?.textContent).toContain('0.1 @ 60,000.00');
    expect(first?.textContent).toContain('Mark 65,000.00');
    expect(first?.querySelector('td[data-label="Unrealized"]')?.textContent).toContain('+$500.00');
  });

  it('账户切片交给 provider 持仓卡,并标成只读', async () => {
    const seen: string[] = [];
    const dispose = registerExecutorUi({
      pluginId: 'test',
      kind: 'perp',
      PositionCard: (props) => {
        seen.push(`${props.position.instrument.ticker}:${props.readOnly === true ? 'readonly' : 'actions'}:${props.t?.locale ?? ''}`);
        return createElement('div', { 'data-provider-position': props.position.instrument.ticker }, props.position.qty);
      },
    });
    try {
      const view = render(fakeApi({
        portfolios: [{
          ...ACCOUNT_WIRE,
          id: 'acct:live',
          scope: { kind: 'account', accountId: 'live' },
          label: 'Binance · Live',
          executor: {
            executorId: 'live:test:linear-usdt',
            pluginId: 'test',
            kind: 'perp',
            venue: 'test',
            mode: 'live',
            marketType: 'linear-usdt',
            currency: 'USDT',
          },
        }],
        failures: [],
      }));
      await settle();
      expect(view.queryAll('.dsh-invest-asset-position')).toHaveLength(0);
      expect(view.queryAll('[data-provider-position]')).toHaveLength(2);
      expect(view.text()).toContain('0.1');
      expect(seen).toEqual(['BTC/USDT:readonly:en', 'ETH/USDT:readonly:en']);
    } finally {
      dispose();
    }
  });

  it('点 provider 持仓卡（含标的按钮）把结构化目标交给详情入口', async () => {
    const onOpenInstrument = vi.fn();
    const dispose = registerExecutorUi({
      pluginId: 'test',
      kind: 'perp',
      PositionCard: (props) => createElement(PositionCardFrame, {
        ...props,
        provider: 'test',
        venue: { mark: 'T', accent: '#5b9dff', name: 'Test' },
      }),
    });
    try {
      mounted = mount(createElement(AssetSurface, {
        localeSource: createLocaleSource(),
        settings: readySettings(),
        visible: true,
        portfolios: fakeApi({
          portfolios: [{
            ...ACCOUNT_WIRE,
            id: 'acct:live',
            scope: { kind: 'account', accountId: 'live' },
            label: 'Test · Live',
            availableCash: 1234,
            positions: [{
              ...ACCOUNT_WIRE.positions[0], leverage: 10, margin: 600, marginMode: 'cross',
              instrument: { ...ACCOUNT_WIRE.positions[0].instrument, name: 'Bitcoin' },
            }],
            executor: {
              executorId: 'live:test:linear-usdt',
              pluginId: 'test',
              kind: 'perp',
              venue: 'test',
              mode: 'live',
              marketType: 'linear-usdt',
              currency: 'USDT',
            },
          }],
          failures: [],
        }).api,
        workspace: '/work/demo',
        onOpenInstrument,
      }));
      await settle();
      const card = mounted.query('[data-executor-ui-slot="position"]') as HTMLElement | null;
      expect(card).not.toBeNull();
      expect(card?.textContent).toContain('Bitcoin');
      expect(card?.textContent).toContain('10x');
      expect(card?.textContent).toContain('600.00');
      expect(card?.textContent).toContain('1,234.00');
      await flush(() => { card?.click(); });
      expect(onOpenInstrument).toHaveBeenLastCalledWith({ venue: 'binance', ticker: 'BTC/USDT' });

      const identity = card?.querySelector('.dsh-invest-executor-pos-identity-action') as HTMLElement | null;
      expect(identity).not.toBeNull();
      await flush(() => { identity?.click(); });
      expect(onOpenInstrument).toHaveBeenCalledTimes(2);
      expect(onOpenInstrument).toHaveBeenLastCalledWith({ venue: 'binance', ticker: 'BTC/USDT' });
    } finally {
      dispose();
    }
  });

  it('没有持仓时只留一句空态,不画表头', async () => {
    const view = render(fakeApi({
      portfolios: [{
        ...ACCOUNT_WIRE,
        positions: [],
        exposure: { net: 0, gross: 0 },
        unrealizedPnl: 0,
      }],
      failures: [],
    }));
    await settle();
    expect(view.text()).toContain(DICT_EN['asset.positions.empty']);
    expect(view.query('.dsh-invest-asset-table')).toBeNull();
  });
});

describe('对账', () => {
  it('只画有差额的行,并且升到页级', async () => {
    const view = render(fakeApi());
    await settle();
    const recon = view.query('.dsh-invest-asset-recon');
    expect(recon).not.toBeNull();
    expect(recon?.textContent).toContain('ETH/USDT');
    expect(recon?.textContent).not.toContain('BTC/USDT');
    // 只有一个账户时不必画账户列。
    expect(recon?.querySelector('thead')?.textContent).not.toContain(DICT_EN['asset.recon.portfolio']);
    expect(recon?.getAttribute('aria-label')).toBe(DICT_EN['asset.recon.title']);
    expect(recon?.querySelector('.dsh-invest-asset-notice-count')?.textContent).toBe('1');
    // 差额带符号;它不是盈亏,不上红绿。
    const diffs = Array.from(recon?.querySelectorAll('td.dsh-invest-asset-notice-diff') ?? []);
    expect(diffs.map((cell) => cell.textContent)).toEqual(['+1']);
    expect(diffs[0]?.className).not.toContain('dsh-invest-asset-up');
    expect(diffs[0]?.className).not.toContain('dsh-invest-asset-down');
  });

  it('设置关掉对账时整块不画', async () => {
    const view = render(fakeApi(), readySettings({ showReconciliation: false }));
    await settle();
    expect(view.query('.dsh-invest-asset-recon')).toBeNull();
  });

  it('主动关闭后不再提示,再取数也不复活', async () => {
    const fake = fakeApi();
    const view = render(fake);
    await settle();
    expect(view.text()).toContain(DICT_EN['asset.recon.expires'].replace('{sec}', '30'));
    const dismiss = view.queryAll('button')
      .find((button) => button.getAttribute('aria-label') === DICT_EN['asset.recon.dismiss']);
    expect(dismiss).toBeDefined();
    await flush(() => { (dismiss as HTMLElement).click(); });
    expect(view.query('.dsh-invest-asset-recon')).toBeNull();

    const refresh = view.queryAll('button')
      .find((button) => button.getAttribute('aria-label') === DICT_EN['asset.refresh']);
    await flush(() => { (refresh as HTMLElement).click(); });
    await settle();
    expect(fake.refreshes).toBe(1);
    expect(view.query('.dsh-invest-asset-recon')).toBeNull();
  });

  it('后台倒计时到点后整块消失', async () => {
    vi.useFakeTimers();
    try {
      const view = render(fakeApi(), readySettings());
      await settle();
      expect(view.query('.dsh-invest-asset-recon')).not.toBeNull();
      await flush(async () => { await vi.advanceTimersByTimeAsync(RECON_TTL_MS + 1_000); });
      expect(view.query('.dsh-invest-asset-recon')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('账户 / 策略切换', () => {
  it('同一策略的同名会话独立展开，推送后按会话 ID 保留选择，空仓不借用另一条仓位', async () => {
    const session = (id: string): AssetPortfolio => ({
      ...STRATEGY_WIRE, id: STRATEGY_WIRE.id + ':' + id, sessionTitle: '趋势',
      scope: { ...STRATEGY_WIRE.scope, executorSessionId: id },
    });
    const first = session('es_a');
    const second = { ...session('es_b'), positions: [], exposure: { net: 0, gross: 0 }, unrealizedPnl: 0 };
    const source = fakeApi({ portfolios: [first, second], failures: [] });
    const view = render(source, readySettings({ defaultSlice: 'strategy' }));
    await settle();
    expect(tabOf(view, DICT_EN['asset.slice.strategy']).querySelector('.dsh-invest-asset-tab-count')?.textContent).toBe('1');
    expect(view.queryAll('.dsh-invest-asset-book-session').map(node => node.textContent)).toEqual(['es_a · 趋势', 'es_b · 趋势']);
    expect(view.text()).toContain('SOL/USDT');
    await flush(() => { (view.queryAll('.dsh-invest-asset-book-row')[1] as HTMLElement).click(); });
    expect(view.text()).toContain(DICT_EN['asset.positions.empty']);
    expect(view.text()).not.toContain('SOL/USDT');
    await flush(() => source.emit({ portfolios: [second, first], failures: [] }));
    expect(view.query('[aria-expanded="true"]')?.textContent).toContain('es_b');
    await flush(() => source.emit({ portfolios: [{ ...first, realizedPnlIncomplete: true }], failures: [] }));
    expect(view.query('.dsh-invest-asset-book-session')?.textContent).toContain('es_a');
    expect(view.text()).toContain('SOL/USDT');
    expect(view.text()).not.toContain('+$30.00');
  });

  it('单策略在名称下显示自身敞口、盈亏和持仓，页顶没有汇总', async () => {
    const view = render(fakeApi());
    await settle();
    await flush(() => { tabOf(view, DICT_EN['asset.slice.strategy']).click(); });
    const text = view.text();
    expect(text).toContain('BTC 动量');
    expect(text).toContain('SOL/USDT');
    expect(view.query('.dsh-invest-asset-hero, .dsh-invest-asset-band')).toBeNull();
    expect(view.queryAll('.dsh-invest-asset-book .dsh-invest-asset-stat-value').map(item => item.textContent))
      .toEqual(['$1,100.00', '+$1,100.00', '+$100.00', '+$30.00']);
    expect(text).toContain(DICT_EN['asset.stat.gross']);
    expect(text).toContain(DICT_EN['asset.stat.unrealized']);
    expect(text).not.toContain(DICT_EN['asset.hero.equity']);
  });

  it('多个策略各自显示明细，展开、推送和切换时都不跨策略相加', async () => {
    const second: AssetPortfolio = {
      ...STRATEGY_WIRE, id: 'strat:second', scope: { kind: 'strategy', strategyId: 'second' },
      label: 'Short', equity: 3200, exposure: { net: -250, gross: 250 }, realizedPnl: -12, unrealizedPnl: -8,
      positions: [{ ...STRATEGY_WIRE.positions[0], instrument: { venue: 'test', ticker: 'TSLA/USDT' },
        qty: -1, avgPrice: 242, markPrice: 250, notional: -250, unrealizedPnl: -8, weight: -1 }],
    };
    const source = fakeApi({ portfolios: [ACCOUNT_WIRE, STRATEGY_WIRE, second], failures: [] });
    const view = render(source, readySettings({ defaultSlice: 'strategy' }));
    await settle();
    const noSummary = () => {
      expect(view.query('.dsh-invest-asset-hero, .dsh-invest-asset-band, .dsh-invest-asset-recon')).toBeNull();
      expect(view.text()).not.toContain(DICT_EN['asset.stat.concentration']);
      expect(view.text()).not.toContain('$1,350.00');
    };
    noSummary();
    const rows = view.queryAll('.dsh-invest-asset-book-row');
    expect(rows[0]?.textContent).toContain('$1,100.00');
    expect(rows[1]?.textContent).toContain('$250.00');
    expect(view.text()).toContain('SOL/USDT');
    await flush(() => { (rows[1] as HTMLElement).click(); });
    expect(view.text()).toContain('TSLA/USDT');
    expect(view.text()).not.toContain('SOL/USDT');
    expect(view.query('.dsh-invest-asset-book-body')?.textContent).toContain('$3,200.00');
    expect(view.query('.dsh-invest-asset-book-body')?.textContent).toContain('-$12.00');
    await flush(() => source.emit({ portfolios: [ACCOUNT_WIRE, { ...second, realizedPnl: -18 }], failures: [] }));
    noSummary();
    expect(view.query('.dsh-invest-asset-book')?.textContent).toContain('-$18.00');
    await flush(() => { tabOf(view, DICT_EN['asset.slice.account']).click(); });
    expect(view.query('.dsh-invest-asset-hero-value')?.textContent).toBe('$10,500.00');
    expect(view.query('.dsh-invest-asset-band')).not.toBeNull();
  });

  it('策略逐仓选择与账户相同的卡片，保留排序、筛选、权重和详情入口', async () => {
    const open = vi.fn();
    const dispose = registerExecutorUi({
      pluginId: 'test',
      kind: 'perp',
      PositionCard: (props) => createElement(PositionCardFrame, {
        ...props, provider: 'test', venue: { mark: 'T', name: 'Test', accent: '#5b9dff' },
      }),
    });
    try {
      const instrument = { venue: 'test', ticker: 'ETH/USDT:USDT', market: 'linear-usdt' };
      const strategy = {
        ...STRATEGY_WIRE,
        positions: [
          { ...STRATEGY_WIRE.positions[0], weight: 0.25, unrealizedPnl: 100 },
          { instrument, qty: -1, avgPrice: 3200, markPrice: 3300, notional: -3300, unrealizedPnl: -100,
            weight: -0.75, leverage: 10, marginMode: 'isolated' as const, margin: 350, liquidationPrice: 3520 },
        ],
        exposure: { net: -2200, gross: 4400 }, unrealizedPnl: 0,
      };
      const source = fakeApi({ portfolios: [strategy], failures: [] });
      mounted = mount(createElement(AssetSurface, {
        localeSource: createLocaleSource(), settings: readySettings(), visible: true,
        portfolios: source.api, onOpenInstrument: open,
      }));
      await settle();
      const view = mounted;
      const cards = () => view.queryAll('[data-executor-ui-slot="position"]');
      expect(cards()).toHaveLength(2);
      expect(cards()[0]?.getAttribute('data-executor-ui')).toBe('test');
      expect(cards()[0]?.getAttribute('data-pos-side')).toBe('short');
      expect(cards()[0]?.textContent).toContain('75.0%');
      expect(cards()[0]?.textContent).toContain('USDT');
      expect(cards()[0]?.textContent).toContain('Isolated 10x');
      expect(cards()[0]?.textContent).toContain('Margin (USDT)350.00');
      expect(cards()[0]?.textContent).toContain('Liquidation price (USDT)3,520');
      expect(cards()[0]?.textContent).not.toContain('Available margin');
      expect(cards()[1]?.textContent).toContain('SOL/USDT');
      expect(view.query('[data-pos-action], [data-mode], .dsh-invest-asset-table')).toBeNull();
      await flush(() => (cards()[0] as HTMLElement).click());
      expect(open).toHaveBeenCalledExactlyOnceWith(instrument);
      const click = (label: string) => flush(() => {
        (view.queryAll('button').find((node) => node.textContent === label) as HTMLElement).click();
      });
      await click(DICT_EN['asset.positions.sortPnl']);
      expect(cards()[0]?.textContent).toContain('SOL/USDT');
      await click(DICT_EN['asset.side.short']);
      expect(cards()).toHaveLength(1);
      expect(cards()[0]?.textContent).toContain('ETH/USDT:USDT');
      expect(view.text()).toContain('1 / 2');
      await flush(() => source.emit({ portfolios: [{
        ...strategy, positions: [{ ...strategy.positions[1]!, weight: -1 }],
      }], failures: [] }));
      expect(cards()[0]?.textContent).toContain('100.0%');
    } finally { dispose(); }
  });

  it('空分类给可断言的空态,而不是一块空白', async () => {
    const view = render(fakeApi({ portfolios: [ACCOUNT_WIRE], failures: [] }));
    await settle();
    await flush(() => { tabOf(view, DICT_EN['asset.slice.strategy']).click(); });
    expect(view.text()).toContain(DICT_EN['asset.empty.strategies.title']);
    expect(view.text()).toContain(DICT_EN['asset.empty.showAccounts']);
  });

  it('方向键可以在两个页签之间切换', async () => {
    const view = render(fakeApi());
    await settle();
    const first = view.queryAll('[role="tab"]')[0] as HTMLElement;
    await flush(() => {
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(view.text()).toContain('BTC 动量');
  });
});

describe('默认切片', () => {
  it('账户切片为空、策略有数据时落在策略并说明', async () => {
    const view = render(fakeApi({ portfolios: [STRATEGY_WIRE], failures: [] }));
    await settle();
    const text = view.text();
    expect(text).toContain('BTC 动量');
    expect(text).toContain(DICT_EN['asset.empty.switchedToStrategy']);
    expect(view.queryAll('[data-executor-ui-slot="position"]')).toHaveLength(1);
    expect(view.query('.dsh-invest-asset-table')).toBeNull();
  });

  it('偏好策略时即使账户有数据也落在策略', async () => {
    const view = render(fakeApi(), readySettings({ defaultSlice: 'strategy' }));
    await settle();
    expect(view.text()).toContain('BTC 动量');
    expect(view.text()).not.toContain(DICT_EN['asset.hero.equity']);
  });
});

describe('多个组合', () => {
  const second: AssetPortfolio = {
    ...ACCOUNT_WIRE,
    id: 'acct:second',
    label: 'Paper · Second',
    scope: { kind: 'account', accountId: 'second' },
  };

  it('行头带关键数,一次只展开一个,aria 关系对得上', async () => {
    const view = render(fakeApi({ portfolios: [ACCOUNT_WIRE, second], failures: [] }));
    await settle();
    const rows = view.queryAll('.dsh-invest-asset-book-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.getAttribute('aria-expanded')).toBe('true');
    expect(rows[1]?.getAttribute('aria-expanded')).toBe('false');
    const openBody = rows[0]?.getAttribute('aria-controls');
    expect(openBody).not.toBeNull();
    expect(view.query(`#${openBody}`)).not.toBeNull();
    // 展开体由可见的组合名标注,而不是另抄一份文案。
    const labelledBy = view.query(`#${openBody}`)?.getAttribute('aria-labelledby');
    expect(labelledBy).not.toBeNull();
    expect(view.query(`#${labelledBy}`)?.textContent).toBe(ACCOUNT_WIRE.label);
    // 收起的行不声明一个不存在的 id。
    expect(rows[1]?.getAttribute('aria-controls')).toBeNull();
    await flush(() => { (rows[1] as HTMLElement).click(); });
    const after = view.queryAll('.dsh-invest-asset-book-row');
    expect(after[0]?.getAttribute('aria-expanded')).toBe('false');
    expect(after[1]?.getAttribute('aria-expanded')).toBe('true');
    const nextBody = after[1]?.getAttribute('aria-controls');
    expect(nextBody).not.toBeNull();
    expect(view.query(`#${nextBody}`)).not.toBeNull();
    expect(after[0]?.getAttribute('aria-controls')).toBeNull();
    expect(view.queryAll('.dsh-invest-asset-position')).toHaveLength(2);
    // 两个账户都有差额时,对账表才需要账户列。
    expect(view.query('.dsh-invest-asset-recon thead')?.textContent)
      .toContain(DICT_EN['asset.recon.portfolio']);

    // 再点一次已经展开的行:全部收起,不会自动弹回第一个。
    await flush(() => { (after[1] as HTMLElement).click(); });
    const collapsed = view.queryAll('.dsh-invest-asset-book-row');
    expect(collapsed.every((row) => row.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(collapsed.every((row) => row.getAttribute('aria-controls') === null)).toBe(true);
    expect(view.queryAll('.dsh-invest-asset-position')).toHaveLength(0);

    // 收起状态下再点一行还能展开。
    await flush(() => { (collapsed[0] as HTMLElement).click(); });
    expect(view.queryAll('.dsh-invest-asset-book-row')[0]?.getAttribute('aria-expanded')).toBe('true');
    expect(view.queryAll('.dsh-invest-asset-position')).toHaveLength(2);
  });

  it('列头给数字命名;计算时间一致时不逐行重复', async () => {
    const view = render(fakeApi({ portfolios: [ACCOUNT_WIRE, second], failures: [] }));
    await settle();
    const head = view.query('.dsh-invest-asset-book-colhead');
    expect(head?.textContent).toContain(DICT_EN['asset.book.label']);
    expect(head?.textContent).toContain(DICT_EN['asset.book.col.equity']);
    expect(head?.textContent).toContain(DICT_EN['asset.col.unrealized']);
    expect(view.queryAll('.dsh-invest-asset-book-meta')).toHaveLength(0);
  });

  it('空组合不参与计算时间比较', async () => {
    const empty: AssetPortfolio = {
      ...second,
      positions: [],
      exposure: { net: 0, gross: 0 },
      unrealizedPnl: 0,
      asOf: ACCOUNT_WIRE.asOf - 120_000,
    };
    const view = render(fakeApi({ portfolios: [ACCOUNT_WIRE, empty], failures: [] }));
    await settle();
    expect(view.queryAll('.dsh-invest-asset-book-meta')).toHaveLength(0);
  });

  it('组合的计算时间不一致时,每行才显示自己的时间', async () => {
    const stale = { ...second, asOf: ACCOUNT_WIRE.asOf - 120_000 };
    const view = render(fakeApi({ portfolios: [ACCOUNT_WIRE, stale], failures: [] }));
    await settle();
    expect(view.queryAll('.dsh-invest-asset-book-meta')).toHaveLength(2);
  });
});

describe('现价订阅', () => {
  const marked: AssetPortfolio = {
    ...ACCOUNT_WIRE,
    executor: {
      executorId: 'live:binance:linear-usdt',
      pluginId: 'binance',
      kind: 'perp',
      venue: 'binance',
      mode: 'live',
      marketType: 'linear-usdt',
    },
    positions: ACCOUNT_WIRE.positions,
  };

  /** 一条可控的报价订阅。 */
  function quoteApi(): {
    readonly api: InvestQuotesApi;
    emit(prices: Readonly<Record<string, number>>): void;
    readonly subscribes: number;
    readonly stops: number;
    readonly rows: readonly QuoteRowInput[];
  } {
    let handlers: Parameters<NonNullable<InvestQuotesApi['subscribeRows']>>[1] | undefined;
    let subscribes = 0;
    let stops = 0;
    let rows: readonly QuoteRowInput[] = [];
    const markKey = (ticker: string) => instrumentRefKey({ venue: 'binance', market: 'linear-usdt', ticker });
    const quote = (key: string, price: number) => ({
      key, price, prevClose: price, pct: 0, chg: 0,
      providerId: 'test', asOf: 1, fetchedAt: 1, stale: false,
    });
    const api: InvestQuotesApi = {
      subscribeRows(need, next) {
        subscribes += 1;
        rows = need.rows;
        handlers = next;
        queueMicrotask(() => {
          next.onQuotes([
            quote(markKey('BTC/USDT'), 70_000),
            quote(markKey('ETH/USDT'), 3_000),
          ]);
        });
        return () => { stops += 1; };
      },
    };
    return {
      api,
      emit(prices) {
        handlers?.onQuotes(Object.entries(prices).map(([key, price]) => quote(key, price)));
      },
      get subscribes() { return subscribes; },
      get stops() { return stops; },
      get rows() { return rows; },
    };
  }

  it('持仓标的走报价订阅,现价与盈亏跟着推送走', async () => {
    const quotes = quoteApi();
    mounted = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      portfolios: fakeApi({ portfolios: [marked], failures: [] }).api,
      quotes: quotes.api,
      workspace: '/work/demo',
    }));
    await settle();

    // 行按场所 + 交易面标的给出，不含 id。
    expect(quotes.rows).toEqual([
      { venue: 'binance', ticker: 'BTC/USDT', market: 'linear-usdt' },
      { venue: 'binance', ticker: 'ETH/USDT', market: 'linear-usdt' },
    ]);
    expect(mounted.text()).toContain('$10,800.00');
    expect(mounted.text()).toContain('Mark 70,000.00');
    expect(mounted.text()).toContain('+$1,000.00');

    // 下一帧只改 BTC：权益随未实现盈亏平移。
    await flush(() => {
      quotes.emit({
        [instrumentRefKey({ venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT' })]: 72_000,
        [instrumentRefKey({ venue: 'binance', market: 'linear-usdt', ticker: 'ETH/USDT' })]: 3_000,
      });
    });
    expect(mounted.text()).toContain('$11,000.00');
    expect(mounted.text()).toContain('Mark 72,000.00');
    expect(mounted.text()).toContain('+$1,200.00');
  });

  it('报价订阅被宿主判死时给一句说明,不装作现价还在', async () => {
    const api: InvestQuotesApi = {
      subscribeRows(_need, handlers) {
        queueMicrotask(() => { handlers.onStatus?.('down'); });
        return () => undefined;
      },
    };
    mounted = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      portfolios: fakeApi({ portfolios: [marked], failures: [] }).api,
      quotes: api,
      workspace: '/work/demo',
    }));
    await settle();
    expect(mounted.query('[data-testid="asset-quotes-stopped"]')?.textContent)
      .toContain(DICT_EN['asset.quotes.stopped']);
  });

  it('页面隐藏时报价订阅退订', async () => {
    const quotes = quoteApi();
    mounted = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      portfolios: fakeApi({ portfolios: [marked], failures: [] }).api,
      quotes: quotes.api,
      workspace: '/work/demo',
    }));
    await settle();
    expect(quotes.subscribes).toBe(1);

    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await flush(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(quotes.stops).toBe(1);
    hidden.mockRestore();
  });
});

describe('页面不可见', () => {
  it('隐藏时退订,恢复后重新订阅', async () => {
    let subscribes = 0;
    let stops = 0;
    const api: InvestPortfoliosApi = {
      subscribe(_options, handlers) {
        subscribes += 1;
        queueMicrotask(() => { handlers.onPortfolios(BODY, { asOf: 1_760_000_000_000 }); });
        return {
          stop: () => { stops += 1; },
          refresh: () => undefined,
        };
      },
    };
    mounted = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      portfolios: api,
      workspace: '/work/demo',
    }));
    await settle();
    expect(subscribes).toBe(1);
    expect(stops).toBe(0);

    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await flush(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(stops).toBe(1);

    hidden.mockRestore();
    await flush(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await settle();
    expect(subscribes).toBe(2);
    expect(stops).toBe(1);
  });
});

describe('失败与重试', () => {
  it('503 说清「宿主没有接交易运行时」并给重试', async () => {
    const view = render(retryApi({
      ok: false,
      code: 'not-implemented',
      message: '这个部署没有接交易运行时。',
      retryable: true,
    }));
    await settle();
    expect(view.text()).toContain('这个部署没有接交易运行时。');
    expect(view.text()).toContain(DICT_EN['asset.retry']);
    // 失败之后不再挂着「正在读取」。
    expect(view.text()).not.toContain(DICT_EN['asset.loading']);
    expect(view.query('.dsh-invest-asset-notice.is-error')).not.toBeNull();
    expect(view.query('.dsh-invest-asset-notice-code')?.textContent).toBe('not-implemented');
  });

  it('订阅被宿主终结后，重试会重新订阅', async () => {
    const fake = downApi();
    const view = render(fake);
    await settle();
    expect(view.text()).toContain(DICT_EN['asset.subscriptionUnavailable']);
    const retry = view.queryAll('button').find((button) => button.textContent?.includes(DICT_EN['asset.retry']));
    await flush(() => { (retry as HTMLElement).click(); });
    await settle();
    expect(fake.subscribes()).toBe(2);
  });

  it('重试按钮重新订阅后推来的帧替换失败横幅', async () => {
    const view = render(retryApi({
      ok: false,
      code: 'not-implemented',
      message: '暂时不可用。',
      retryable: true,
    }));
    await settle();
    expect(view.text()).toContain('暂时不可用。');
    const retry = view.queryAll('button').find((button) => button.textContent?.includes(DICT_EN['asset.retry']));
    await flush(() => { (retry as HTMLElement).click(); });
    await settle();
    expect(view.text()).not.toContain('暂时不可用。');
    expect(view.text()).toContain('Paper · Main');
  });

  it('宿主 failure 列表逐条显示,不吞掉', async () => {
    const view = render(fakeApi());
    await settle();
    expect(view.text()).toContain('账户快照读不到');
    const notice = view.query('.dsh-invest-asset-notice.is-info');
    expect(notice?.querySelector('.dsh-invest-asset-notice-count')?.textContent).toBe('1');
  });

  it('空组合给一句空态与去策略页的提示', async () => {
    const view = render(fakeApi({ portfolios: [], failures: [] }));
    await settle();
    expect(view.text()).toContain(DICT_EN['asset.empty']);
    expect(view.text()).toContain(DICT_EN['asset.emptyHint']);
  });
});

describe('等待与看门狗', () => {
  it('一帧都等不到时落成可重试的失败,刷新按钮不永远转', async () => {
    vi.useFakeTimers();
    try {
      const view = render(silentApi());
      expect(view.text()).toContain(DICT_EN['asset.loading']);
      await flush(async () => { await vi.advanceTimersByTimeAsync(13_000); });
      expect(view.text()).toContain(DICT_EN['asset.timeout']);
      expect(view.text()).not.toContain(DICT_EN['asset.loading']);
      const refresh = view.queryAll('button')
        .find((button) => button.getAttribute('aria-label') === DICT_EN['asset.refresh']);
      expect((refresh as HTMLButtonElement).disabled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('订阅已 ack 但首帧没到,看门狗仍会落成可重试失败', async () => {
    vi.useFakeTimers();
    try {
      const api: InvestPortfoliosApi = {
        subscribe(_options, handlers) {
          queueMicrotask(() => { handlers.onStatus?.('live'); });
          return { stop: () => undefined, refresh: () => undefined };
        },
      };
      const view = render({ api });
      expect(view.text()).toContain(DICT_EN['asset.loading']);
      await flush(async () => { await vi.advanceTimersByTimeAsync(13_000); });
      expect(view.text()).toContain(DICT_EN['asset.timeout']);
      expect(view.text()).not.toContain(DICT_EN['asset.loading']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('报错后再刷新又没回应时,看门狗把刷新按钮放回来', async () => {
    vi.useFakeTimers();
    try {
      const api: InvestPortfoliosApi = {
        subscribe(_options, handlers) {
          queueMicrotask(() => { handlers.onError?.('upstream-error', '读数失败'); });
          return { stop: () => undefined, refresh: () => undefined };
        },
      };
      const view = render({ api });
      await settle();
      expect(view.text()).toContain('读数失败');
      const retry = view.queryAll('button')
        .find((button) => button.textContent?.includes(DICT_EN['asset.retry']));
      await flush(() => { (retry as HTMLElement).click(); });
      expect(view.query('.dsh-invest-asset-icon-button.is-refreshing')).not.toBeNull();
      await flush(async () => { await vi.advanceTimersByTimeAsync(13_000); });
      expect(view.query('.dsh-invest-asset-icon-button.is-refreshing')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('刷新', () => {
  it('手动刷新让宿主立刻重算并通知调用方', async () => {
    const fake = fakeApi();
    const onNotify = vi.fn();
    mounted = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      portfolios: fake.api,
      workspace: '/work/demo',
      onNotify,
    }));
    await settle();
    expect(fake.refreshes).toBe(0);
    const refresh = mounted.queryAll('button').find((button) => button.getAttribute('aria-label') === DICT_EN['asset.refresh']);
    await flush(() => { (refresh as HTMLElement).click(); });
    await settle();
    expect(fake.refreshes).toBe(1);
    expect(onNotify).toHaveBeenCalled();
  });
});

describe('排序与筛选', () => {
  /** 敞口序与盈亏序不同,才能看出排序真的换了。 */
  const SORT_WIRE = {
    portfolios: [{
      ...ACCOUNT_WIRE,
      positions: [
        { instrument: { venue: 'test', ticker: 'AAA' }, qty: 1, avgPrice: 3_000, markPrice: 3_000, notional: 3_000, unrealizedPnl: -100, weight: 0.3 },
        { instrument: { venue: 'test', ticker: 'BBB' }, qty: -1, avgPrice: 2_000, markPrice: 2_000, notional: -2_000, unrealizedPnl: 900, weight: -0.2 },
        { instrument: { venue: 'test', ticker: 'CCC' }, qty: 1, avgPrice: 1_000, markPrice: 1_000, notional: 1_000, unrealizedPnl: 50, weight: 0.1 },
      ],
      exposure: { net: 2_000, gross: 6_000 },
      reconciliation: [],
      realizedPnl: 0,
      unrealizedPnl: 850,
    }],
    failures: [],
  };

  const symbols = (view: Mounted): (string | null)[] => view
    .queryAll('.dsh-invest-asset-position .dsh-invest-asset-symbol')
    .map((element) => element.textContent);

  const button = (view: Mounted, label: string): HTMLElement => {
    const found = view.queryAll('button').find((one) => one.textContent === label);
    expect(found, `工具条按钮 ${label}`).toBeDefined();
    return found as HTMLElement;
  };

  it('按盈亏排序、按多空筛选,计数跟着变,两者可以叠加', async () => {
    const view = render(fakeApi(SORT_WIRE));
    await settle();
    expect(symbols(view)).toEqual(['AAA', 'BBB', 'CCC']);

    await flush(() => { button(view, DICT_EN['asset.positions.sortPnl']).click(); });
    expect(symbols(view)).toEqual(['BBB', 'CCC', 'AAA']);

    await flush(() => { button(view, DICT_EN['asset.side.short']).click(); });
    expect(symbols(view)).toEqual(['BBB']);
    expect(view.text()).toContain('1 / 3');

    // 换排序不丢筛选。
    await flush(() => { button(view, DICT_EN['asset.positions.sortExposure']).click(); });
    expect(symbols(view)).toEqual(['BBB']);

    await flush(() => { button(view, DICT_EN['asset.side.long']).click(); });
    expect(symbols(view)).toEqual(['AAA', 'CCC']);
  });

  it('筛到空时说「没有符合筛选」,不是「没有持仓」', async () => {
    const view = render(fakeApi({
      portfolios: [{ ...ACCOUNT_WIRE, positions: [ACCOUNT_WIRE.positions[0]] }],
      failures: [],
    }));
    await settle();
    await flush(() => { button(view, DICT_EN['asset.side.short']).click(); });
    expect(view.text()).toContain(DICT_EN['asset.positions.filteredEmpty']);
    expect(view.text()).not.toContain(DICT_EN['asset.positions.empty']);
  });

  it('没有持仓时不画工具条', async () => {
    const view = render(fakeApi({ portfolios: [{ ...ACCOUNT_WIRE, positions: [] }], failures: [] }));
    await settle();
    expect(view.query('.dsh-invest-asset-positions-head')).toBeNull();
    expect(view.text()).toContain(DICT_EN['asset.positions.empty']);
  });
});


describe('实盘入口', () => {
  it('读取状态,点击后打开执行会话并把当前 agent 带过去', async () => {
    const openedAgents: string[] = [];
    const live: LiveSessionApi = {
      read: async () => ({ running: false }),
      open: async (agentSessionId) => {
        openedAgents.push(agentSessionId ?? '');
        return { ok: true, reused: false };
      },
    };
    let openedPage = false;
    const view = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      portfolios: fakeApi().api,
      workspace: '/work/demo',
      liveSession: live,
      sessionId: 'agent_1',
      onOpenExecutorSession: () => { openedPage = true; },
    }));
    await settle();
    const button = view.query('.dsh-invest-asset-live-button') as HTMLElement | null;
    expect(button).not.toBeNull();
    expect(button?.textContent).toContain(DICT_EN['asset.live.open']);
    await flush(() => { button?.click(); });
    expect(openedAgents).toEqual(['agent_1']);
    expect(openedPage).toBe(true);
    view.unmount();
  });

  it('没有 live 连接时用宿主弹窗说明', async () => {
    const live: LiveSessionApi = {
      read: async () => ({ running: false }),
      open: async () => ({ ok: false, code: 'no-live-accounts', message: 'none', retryable: false }),
    };
    const view = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      portfolios: fakeApi().api,
      liveSession: live,
    }));
    await settle();
    await flush(() => { (view.query('.dsh-invest-asset-live-button') as HTMLElement | null)?.click(); });
    await settle();
    // 弹窗 portal 到 body，不在页面容器里。
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain(DICT_EN['asset.live.failed']);
    expect(dialog?.textContent).toContain(DICT_EN['asset.live.noAccounts']);
    expect(view.query('[data-testid="asset-live-error"]')).toBeNull();
    view.unmount();
  });

  /*
   * 打开失败是用户刚做的那一下的结果：它落在宿主弹窗里（带服务端原文与重试），
   * 状态行不会——紧随其后的状态重读会把批注刷掉，用户看到的就是「点了没反应」。
   */
  it('打开失败用宿主弹窗给出服务端原文，重读状态不会收掉它', async () => {
    let reads = 0;
    let opens = 0;
    const live: LiveSessionApi = {
      read: async () => {
        reads += 1;
        return { running: true };
      },
      open: async () => {
        opens += 1;
        return { ok: false, code: 'duplicate', message: 'session is locked by other-host:1', retryable: true };
      },
    };
    const view = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      portfolios: fakeApi().api,
      liveSession: live,
    }));
    await settle();
    const before = reads;
    await flush(() => { (view.query('.dsh-invest-asset-live-button') as HTMLElement | null)?.click(); });
    await settle();
    // 可重试失败会触发一次状态重读；它成功了也不能把弹窗收掉。
    expect(reads).toBeGreaterThan(before);
    expect(view.query('[data-testid="asset-live-error"]')).toBeNull();
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain(DICT_EN['asset.live.failed']);
    expect(dialog?.textContent).toContain('session is locked by other-host:1');

    // 弹窗里的「重试」再发一次打开请求。
    const retryButton = [...(dialog?.querySelectorAll('button') ?? [])]
      .find((one) => one.textContent === DICT_EN['asset.retry']);
    expect(retryButton).toBeDefined();
    await flush(() => { retryButton?.click(); });
    await settle();
    expect(opens).toBe(2);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('session is locked by other-host:1');

    // 「关闭」收起说明，按钮仍可点（下一次点击再试）。
    const closeButton = [...(document.querySelector('[role="dialog"]')?.querySelectorAll('button') ?? [])]
      .find((one) => one.textContent === DICT_EN['asset.live.dismiss']);
    await flush(() => { closeButton?.click(); });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect((view.query('.dsh-invest-asset-live-button') as HTMLElement | null)?.hasAttribute('disabled')).toBe(false);
    view.unmount();
  });

  /*
   * 锁被另一个本机 DSH 实例持有：弹窗给「强制接管」而不是「重试」（重试只会撞
   * 同一把锁）。接管时带上 force，第二次请求成功后打开整页。
   */
  it('锁在别的实例手里时弹窗给强制接管', async () => {
    const calls: Array<{ readonly force: boolean }> = [];
    const live: LiveSessionApi = {
      read: async () => ({ running: true }),
      open: async (_agentSessionId, options) => {
        calls.push({ force: options?.force === true });
        return options?.force === true
          ? { ok: true, reused: true, tookOver: true }
          : {
            ok: false,
            code: 'live-session-locked',
            message: '服务端中文兜底，界面不该直接显示它。',
            retryable: false,
            owner: { host: 'this-host', pid: 123, local: true },
          };
      },
    };
    let opened = false;
    const view = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      portfolios: fakeApi().api,
      liveSession: live,
      onOpenExecutorSession: () => { opened = true; },
    }));
    await settle();
    await flush(() => { (view.query('.dsh-invest-asset-live-button') as HTMLElement | null)?.click(); });
    await settle();

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain(DICT_EN['asset.live.force']);
    expect(dialog?.textContent).toContain(DICT_EN['asset.live.forceHint']);
    // 先说明情况（含 pid），再说明接管会做什么；不直接显示服务端的中文兜底。
    expect(dialog?.textContent).toContain(DICT_EN['asset.live.lockedTitle']);
    expect(dialog?.textContent).toContain('Another DSH instance on this machine (process 123) is running it.');
    expect(dialog?.textContent).toContain(DICT_EN['asset.live.forceHint']);
    expect(dialog?.textContent).not.toContain('服务端中文兜底');
    // 锁冲突不画重试：重试还是同一把锁。
    expect([...dialog?.querySelectorAll('button') ?? []].some((one) => one.textContent === DICT_EN['asset.retry'])).toBe(false);

    const force = [...dialog?.querySelectorAll('button') ?? []].find((one) => one.textContent === DICT_EN['asset.live.force']);
    await flush(() => { force?.click(); });
    await settle();
    expect(calls).toEqual([{ force: false }, { force: true }]);
    expect(opened).toBe(true);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    view.unmount();
  });
});

describe('连接交易账户', () => {
  it('页头画出入口,点击交给宿主打开偏好对话框', async () => {
    const onConnectAccount = vi.fn();
    const view = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(),
      settings: readySettings(),
      visible: true,
      portfolios: fakeApi().api,
      onConnectAccount,
    }));
    await settle();

    const button = view.query('[data-testid="asset-connect-account"]') as HTMLElement | null;
    expect(button).not.toBeNull();
    expect(button?.getAttribute('aria-label')).toBe(DICT_EN['asset.connectAccount']);
    expect(button?.textContent).toContain(DICT_EN['asset.connectAccount']);

    await flush(() => { button?.click(); });
    expect(onConnectAccount).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('旧核心没有偏好请求面时不画按钮', async () => {
    const view = render(fakeApi());
    await settle();
    expect(view.query('[data-testid="asset-connect-account"]')).toBeNull();
  });
});

describe('账户币种与对账归属', () => {
  const account = (currency: string, equity: number): AssetPortfolio => ({
    ...ACCOUNT_WIRE, id: 'acct:' + currency, label: currency + ' account', equity,
    scope: { kind: 'account', accountId: currency },
    executor: { executorId: currency, pluginId: 'test', venue: 'test', mode: 'live', kind: 'stock', currency },
  });

  it('每种记账币单独汇总权益与敞口，账目也标明币种', async () => {
    const view = render(fakeApi({ portfolios: [account('CNY', 700), account('USD', 100)], failures: [] }));
    await settle();
    expect(view.queryAll('.dsh-invest-asset-hero-value').map((node) => node.textContent))
      .toEqual(['700.00 CNY', '100.00 USD']);
    expect(view.queryAll('.dsh-invest-asset-band')).toHaveLength(2);
    expect(view.query('.dsh-invest-asset-book-figure')?.textContent).toContain('700.00 CNY');
  });

  it('两个账户只有一笔差额也要标明归属', async () => {
    const view = render(fakeApi({ portfolios: [
      { ...account('CNY', 700), reconciliation: [] }, account('USD', 100),
    ], failures: [] }));
    await settle();
    expect(view.query('.dsh-invest-asset-recon tbody')?.textContent).toContain('USD account');
  });
});

describe('持仓报价与账本的切换', () => {
  function connect() {
    let handlers: Parameters<InvestQuotesApi['subscribeRows']>[1];
    const quotes: InvestQuotesApi = {
      subscribeRows(_need, next) { handlers = next; return () => undefined; },
    };
    const props = { localeSource: createLocaleSource(), settings: readySettings(), visible: true, quotes };
    const api = fakeApi();
    const page = (workspace: string) => createElement(AssetSurface, { ...props, workspace, portfolios: api.api });
    const view = mount(page('/one'));
    mounted = view;
    const quote = {
      key: instrumentRefKey(ACCOUNT_WIRE.positions[0].instrument), price: 70_000, prevClose: 69_000,
      pct: 1, chg: 1_000, providerId: 'test', asOf: Date.now(), fetchedAt: Date.now(), stale: false,
    };
    return { view, page, quote, stream: () => handlers };
  }

  it('换工作区时丢弃上一条订阅的价格和晚到帧', async () => {
    const { view, page, stream, quote } = connect();
    await settle();
    const first = stream();
    await flush(() => first.onQuotes([quote]));
    expect(view.text()).toContain('Mark 70,000.00');
    view.rerender(page('/two'));
    await settle();
    await flush(() => first.onQuotes([{ ...quote, price: 71_000 }]));
    expect(view.text()).toContain('Mark 65,000.00');
    expect(view.text()).toContain('$10,500.00');
  });

  it('报价停止时恢复账本价、权益及原时间，恢复后重新估值', async () => {
    const { view, stream, quote } = connect();
    await settle();
    const time = () => view.query('.dsh-invest-asset-updated')?.textContent;
    const ledgerTime = time();
    await flush(() => stream().onQuotes([quote]));
    await flush(() => stream().onStatus?.('down'));
    expect(view.text()).toContain(DICT_EN['asset.quotes.stopped']);
    expect(view.text()).toContain('Mark 65,000.00');
    expect(view.text()).toContain('$10,500.00');
    expect(time()).toBe(ledgerTime);
    await flush(() => stream().onQuotes([quote]));
    expect(view.text()).toContain('Mark 70,000.00');
    expect(view.text()).not.toContain(DICT_EN['asset.quotes.stopped']);
  });

  it('过期价不能覆盖账本，行情时刻用数据时间', async () => {
    const { view, stream, quote } = connect();
    await settle();
    const time = () => view.query('.dsh-invest-asset-updated')?.textContent;
    const ledgerTime = time();
    await flush(() => stream().onQuotes([{ ...quote, stale: true }]));
    expect(view.text()).toContain('Mark 65,000.00');
    expect(time()).toBe(ledgerTime);
    expect(view.text()).toContain(DICT_EN['asset.quotes.stopped']);
    await flush(() => stream().onQuotes([{ ...quote, asOf: ACCOUNT_WIRE.asOf }]));
    expect(time()).toBe(ledgerTime);
  });

  it('部分过期只回退对应持仓，保留其他标的的有效报价', async () => {
    const { view, stream, quote } = connect();
    await settle();
    await flush(() => stream().onQuotes([
      quote, { ...quote, key: instrumentRefKey(ACCOUNT_WIRE.positions[1].instrument), price: 3000, stale: true },
    ]));
    expect(view.text()).toContain(DICT_EN['asset.quotes.partial']);
    expect(view.text()).toContain('Mark 70,000.00');
    expect(view.text()).toContain('Mark 2,800.00');
  });

  it('报价订阅 12 秒没有首帧时提示现价已停', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { view } = connect();
      await settle();
      await flush(() => { vi.advanceTimersByTime(12_000); });
      expect(view.text()).toContain(DICT_EN['asset.quotes.stopped']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('实盘状态与打开结果的先后顺序', () => {
  function withLive(liveSession: LiveSessionApi) {
    mounted = mount(createElement(AssetSurface, {
      localeSource: createLocaleSource(), settings: readySettings(), visible: true,
      portfolios: fakeApi().api, liveSession,
    }));
    return mounted.query('[data-testid="asset-live-button"]') as HTMLButtonElement;
  }

  it('较早的状态读取不能将已打开的实盘改回空闲', async () => {
    let finish!: (state: { running: boolean }) => void;
    const button = withLive({
      read: () => new Promise((resolve) => { finish = resolve; }),
      open: async () => ({ ok: true, reused: false }),
    });
    await flush(() => button.click());
    expect(button.dataset.state).toBe('running');
    await flush(() => finish({ running: false }));
    expect(button.dataset.state).toBe('running');
  });

  it('重读状态失败也要保留打开失败的弹窗', async () => {
    const button = withLive({
      read: async () => ({ error: 'offline' }),
      open: async () => ({ ok: false, code: 'network', message: 'open failed', retryable: true }),
    });
    await settle();
    await flush(() => button.click());
    await settle();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('open failed');
  });
});
