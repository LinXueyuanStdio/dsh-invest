/**
 * `ChartPage`:两阶段渲染(先框架、后数据)与端口接线。
 *
 * 真 Vela 在这里是必须缺席的 —— 页面认识的是 `createVelaController` 这个工厂,
 * 所以整份 `vela-controller.ts` 被替换掉,页面自己的行为(首帧画了什么、文档读失败
 * 怎么标、动作什么时候注册/注销、状态行怎么读)才是这一层的断言对象。
 *
 * 壳用**真的** `mountShell` + 替身 fetch:动作表、文档客户端与 epoch 全走真代码,
 * 于是「页面注册的六个动作真的进了宿主看得见的那张表」不是靠 mock 声称的。
 *
 * @module tests/client/chart/page
 */

import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * 真 Vela 不进 jsdom:整份 `vela-controller.ts` 换成端口替身(共享账本见
 * `./fake-vela.ts`)。页面自己的行为才是这一层的断言对象。
 */
vi.mock('../../../src/client/chart/vela-controller.ts', () => import('./fake-vela.ts'));

import { ChartPage, tickerForProvider } from '../../../src/client/components/chart-page.tsx';
import { createHostProvider } from '../../../src/client/chart/host-provider.ts';
import { OPEN_LAYOUT_EVENT, OPEN_TRADING_SETTINGS_EVENT } from '../../../src/client/chart/extensions.ts';
import type { WorkspaceInfo } from '../../../src/client/chart/controller.ts';
import { currentVelaExtensionsBridge } from '../../../src/client/chart/extensions.ts';
import type { WebSocketLike } from '../../../src/client/channel/client.ts';
import { STRATEGY_TAB_ID } from '../../../src/client/constants.ts';
import { DICT_ZH } from '../../../src/client/i18n.ts';
import { interpolate } from '../../../src/client/i18n.ts';
import {
  getShell,
  mountShell,
  setSessionId,
  type FetchInitLike,
  type FetchLike,
  type FetchResponseLike,
  type Shell,
} from '../../../src/client/shell.ts';
import { DEFAULT_CHART_DOCUMENT, type ChartDocument } from '../../../src/shared/document.ts';
import { DEFAULT_SETTINGS, normalizeSettings, type InvestSettings } from '../../../src/shared/settings.ts';
import { TestCtx } from '../helpers/harness.ts';
import { flush, mount } from '../helpers/kit.ts';
import { fake, lastController, providerIdsSeen } from './fake-vela.ts';
import { setPageInvest } from '../../../src/client/invest/page-link.ts';

/** 中文翻译:用例断言的是可见文案,不是 key。 */
const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

/** 一条永不主动开合的假 socket(页面用例不关心连接握手)。 */
class SilentSocket implements WebSocketLike {
  addEventListener(): void {
    /* 连接不是这一层的断言对象 */
  }

  send(): void {
    /* 同上 */
  }

  close(): void {
    /* 同上 */
  }
}

/** 成功响应。 */
function okDocument(
  document: ChartDocument,
  source: 'file' | 'backup' | 'default' = 'file',
): FetchResponseLike {
  return { ok: true, status: 200, json: async () => ({ document, revision: 3, source }) };
}

/** 失败响应。 */
function failed(): FetchResponseLike {
  return { ok: false, status: 500, json: async () => ({ message: '磁盘不可读' }) };
}

/** 设置响应。 */
function okSettings(settings: InvestSettings = DEFAULT_SETTINGS): FetchResponseLike {
  return { ok: true, status: 200, json: async () => ({ settings }) };
}

/**
 * 挂一个真壳,并记下文档请求的调用次数。
 *
 * 设置请求按 URL 单独分派:它与文档共用注入的 fetch,而两条读的响应形状不同 ——
 * 用同一个计数器会让「文档读到第几份」变成一个说不清的问题。
 */
function mountTestShell(
  responses: FetchResponseLike[],
  settingsResponse?: FetchResponseLike,
  settingsImpl?: (init?: FetchInitLike) => FetchResponseLike | Promise<FetchResponseLike>,
  sources: readonly unknown[] = [],
  sourcesFail = false,
): {
  shell: Shell;
  fetchCalls: number;
  settingsCalls: number;
} {
  let calls = 0;
  let settingsCalls = 0;
  const fetchImpl: FetchLike = async (input, init) => {
    if (input.includes('/settings')) {
      settingsCalls += 1;
      if (settingsImpl !== undefined) return settingsImpl(init);
      return settingsResponse ?? okSettings();
    }
    if (input.includes('/sources')) {
      if (sourcesFail) return { ok: false, status: 500, json: async () => ({ message: '注册表不可读' }) };
      return { ok: true, status: 200, json: async () => ({ sources }) };
    }
    const response = responses[Math.min(calls, responses.length - 1)] ?? failed();
    calls += 1;
    return response;
  };
  const shell = mountShell(new TestCtx(), {
    WebSocketImpl: SilentSocket as unknown as new (url: string) => WebSocketLike,
    fetchImpl,
  });
  return {
    shell,
    get fetchCalls() {
      return calls;
    },
    get settingsCalls() {
      return settingsCalls;
    },
  };
}

/** 最近造出来的控制器。 */
function controller(): ReturnType<typeof lastController> {
  return lastController();
}

/** 等到页面把文档读完、控制器挂上。 */
async function settle(): Promise<void> {
  await flush(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  fake.reset();
});

afterEach(() => {
  setPageInvest(undefined);
  getShell()?.dispose();
  vi.unstubAllGlobals();
});

describe('自选联动', () => {
  it('工作台活动标的切换时,图表用 .HOST 写法切图', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    setSessionId('s-link');
    let active: string | null = 'binance:ETHUSDT';
    const listeners: Array<() => void> = [];
    setPageInvest({
      getSnapshot: () => ({ activeInstrumentId: active }),
      subscribe: (fn: () => void) => {
        listeners.push(fn);
        return () => {
          const index = listeners.indexOf(fn);
          if (index >= 0) listeners.splice(index, 1);
        };
      },
    } as never);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    active = 'binance:SOLUSDT';
    for (const listener of [...listeners]) listener();
    await settle();
    expect(lastController().getState().symbol).toBe('BINANCE.HOST:SOLUSDT');
    for (const listener of [...listeners]) listener();
    await settle();
    expect(lastController().getState().symbol).toBe('BINANCE.HOST:SOLUSDT');
    active = null;
    for (const listener of [...listeners]) listener();
    await settle();
    fake.failSetSymbol = true;
    active = 'binance:XRPUSDT';
    for (const listener of [...listeners]) listener();
    await settle();
    expect(lastController().getState().symbol).toBe('BINANCE.HOST:SOLUSDT');
    fake.failSetSymbol = false;
    view.unmount();
    setPageInvest(undefined);
    setSessionId(undefined);
  });

  it('没有会话时用工作区 scope,空 ticker 不切图', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    setSessionId(undefined);
    let active: string | null = 'binance:ETHUSDT';
    const listeners: Array<() => void> = [];
    setPageInvest({
      getSnapshot: () => ({ activeInstrumentId: active }),
      subscribe: (fn: () => void) => {
        listeners.push(fn);
        return () => { listeners.splice(listeners.indexOf(fn), 1); };
      },
    } as never);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    active = 'bad';
    for (const listener of [...listeners]) listener();
    await settle();
    expect(lastController().getState().symbol).toBe('BINANCE:BTCUSDT');
    view.unmount();
  });
});

describe('首帧:框架先出来', () => {
  it('读文档还没回来时,框架/状态行/画布容器都已经在 DOM 里', () => {
    // fetch 永远不结算:这一帧就是"数据还没到"。
    const shell = mountShell(new TestCtx(), {
      WebSocketImpl: SilentSocket as unknown as new (url: string) => WebSocketLike,
      fetchImpl: () => new Promise<FetchResponseLike>(() => {}),
    });
    void shell;

    const view = mount(createElement(ChartPage, { t }));
    expect(view.query('.dsh-invest-chart-root')).not.toBeNull();
    expect(view.query('.dsh-invest-chart-header')).not.toBeNull();
    expect(view.query('.dsh-invest-chart-canvas')).not.toBeNull();
    expect(view.text()).toContain(DICT_ZH['chart.status.loading']);
    // 控制器还没造:先画框架,再读数据。
    expect(fake.created).toHaveLength(0);
    view.unmount();
  });

  it('文档读到了才造控制器,并且把文档里的市场/画线/指标一起交进去', async () => {
    const document: ChartDocument = {
      ...DEFAULT_CHART_DOCUMENT,
      symbol: 'COINBASE:BTC-USD',
      timeframe: 'D',
      drawings: [{ id: 'd1', type: 'trendline', points: [{ time: 1, price: 2 }] }],
      studies: [{ id: 's1', language: 'pine', visible: true, title: 'EMA', source: 'plot(1)' }],
    };
    mountTestShell([okDocument(document, 'file')]);

    const view = mount(createElement(ChartPage, { t }));
    await settle();

    expect(fake.created).toHaveLength(1);
    const created = controller();
    expect(created.element).toBe(view.query('.dsh-invest-chart-canvas'));
    expect(created.calls.mount).toHaveLength(1);
    expect(created.options['symbol']).toBe('COINBASE:BTC-USD');
    expect(created.options['timeframe']).toBe('D');
    expect(created.options['theme']).toBe('light');
    // 画线与指标走端口铺回(不是靠工厂选项):失败点因此落在页面能接住的地方。
    expect(created.calls.setDrawings).toHaveLength(1);
    expect((created.calls.setDrawings[0] as unknown[]).length).toBe(1);
    expect(created.calls.addStudy).toHaveLength(1);

    view.unmount();
  });

  it('把注册表里的 vela 引擎交给控制器(没有 velaEngine 的引擎不进去)', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const shell = getShell()!;
    const velaEngine = (): unknown => ({ language: 'pine' });
    shell.engines.register({
      language: 'pine',
      side: 'client',
      capabilities: { incremental: false, visibleRange: false, inputs: false },
      run: async () => ({ plots: [] }),
      velaEngine,
    });
    shell.engines.register({
      language: 'batchonly',
      side: 'host',
      capabilities: { incremental: false, visibleRange: false, inputs: false },
      run: async () => ({ plots: [] }),
    });

    const view = mount(createElement(ChartPage, { t }));
    await settle();

    const engines = controller().options['engines'] as Record<string, () => unknown>;
    expect(Object.keys(engines)).toEqual(['pine']);
    expect(engines['pine']?.()).toEqual({ language: 'pine' });
    view.unmount();
  });

  it('没有壳时只画框架(不炸,也不造控制器)', async () => {
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    expect(view.query('.dsh-invest-chart-root')).not.toBeNull();
    expect(fake.created).toHaveLength(0);
    view.unmount();
  });
});

describe('文档来源与降级', () => {
  it('读失败 → 用默认文档,状态行说"默认"(是降级,不是错误页)', async () => {
    mountTestShell([failed()]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    expect(view.text()).toContain(DICT_ZH['chart.document.degraded']);
    expect(view.text()).toContain('默认');
    // 仍然有画布:文档坏了不该把整页压成空白。
    expect(view.query('.dsh-invest-chart-canvas')).not.toBeNull();
    expect(controller().options['symbol']).toBe(DEFAULT_CHART_DOCUMENT.symbol);
    view.unmount();
  });

  it('source=default → 状态行说"默认文档"(不是错误)', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT, 'default')]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    expect(view.text()).toContain(DICT_ZH['chart.document.default']);
    expect(view.text()).not.toContain(DICT_ZH['chart.document.degraded']);
    view.unmount();
  });

  it('source=backup → 状态行说"已用备份"', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT, 'backup')]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    expect(view.text()).toContain(DICT_ZH['chart.document.backup']);
    view.unmount();
  });

  it('source=file → 不提文档来源(正常情况不该有噪音)', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT, 'file')]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    expect(view.text()).not.toContain(DICT_ZH['chart.document.default']);
    expect(view.text()).not.toContain(DICT_ZH['chart.document.backup']);
    expect(view.text()).not.toContain(DICT_ZH['chart.document.degraded']);
    view.unmount();
  });
});

describe('第一行:当前数据源 + 设置入口', () => {
  it('显示当前 provider,没有旧的数据源下拉', async () => {
    mountTestShell([okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'BINANCE.HOST:BTCUSDT' })]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    const bar = view.query('.dsh-invest-chart-header');
    expect(bar).not.toBeNull();
    expect(bar?.textContent).toContain(interpolate(DICT_ZH['chart.toolbar.provider'], { provider: 'BINANCE.HOST' }));
    expect(view.query('select')).toBeNull();
    expect(view.query('.dsh-invest-chart-symbol-input')).toBeNull();
    expect(view.query('.dsh-invest-chart-apply')).toBeNull();

    const gear = view.query('.dsh-invest-chart-settings') as HTMLButtonElement;
    expect(gear).not.toBeNull();
    expect(gear.getAttribute('aria-label')).toBe(DICT_ZH['chart.toolbar.settings']);
    expect(gear.querySelector('svg')).not.toBeNull();
    view.unmount();
  });

  it('文档是自定义源、设置还是出厂值:第一行显示它,save 时同步成它', async () => {
    let put: InvestSettings | undefined;
    const custom = normalizeSettings({
      custom: [{ id: 'myapi', label: 'My API', urlTemplate: 'https://example.test/bars' }],
    });
    mountTestShell(
      [okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'MYAPI.HOST:BTC' })],
      undefined,
      (init) => {
        if ((init?.method ?? 'GET') === 'PUT') {
          put = JSON.parse(String(init?.body)) as InvestSettings;
          return okSettings(put);
        }
        return okSettings(custom);
      },
    );
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    expect(view.query('.dsh-invest-chart-provider')?.textContent)
      .toContain('MYAPI.HOST');
    await flush(async () => {
      (view.query('.dsh-invest-chart-settings') as HTMLButtonElement).click();
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    });
    const footer = [...document.querySelectorAll('.dsh-invest-dialog-footer .dsh-invest-dialog-button')] as HTMLElement[];
    await flush(async () => {
      footer.at(-1)?.click();
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    });
    expect(put?.activeProvider).toBe('myapi');
    view.unmount();
  });

  it('文档是内置源、设置还是出厂 binance:save 时同步成文档的源', async () => {
    let put: InvestSettings | undefined;
    mountTestShell(
      [okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'COINBASE.HOST:BTC-USD' })],
      undefined,
      (init) => {
        if ((init?.method ?? 'GET') === 'PUT') {
          put = JSON.parse(String(init?.body)) as InvestSettings;
          return okSettings(put);
        }
        return okSettings(DEFAULT_SETTINGS);
      },
    );
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    await flush(async () => {
      (view.query('.dsh-invest-chart-settings') as HTMLButtonElement).click();
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    });
    const footer = [...document.querySelectorAll('.dsh-invest-dialog-footer .dsh-invest-dialog-button')] as HTMLElement[];
    await flush(async () => {
      footer.at(-1)?.click();
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    });
    expect(put?.activeProvider).toBe('coinbase');
    expect(controller().getState().symbol).toBe('COINBASE.HOST:BTC-USD');
    view.unmount();
  });
});

describe('第一行的状态与引导', () => {
  it('宿主标的也不显示「宿主缓存」/asOf —— 实现细节只在设置里', async () => {
    fake.asOf = 1729000000000;
    mountTestShell([okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'BINANCE.HOST:BTCUSDT' })]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    expect(view.text()).not.toContain('宿主缓存');
    expect(view.text()).not.toContain('asOf');
    expect(view.query('.dsh-invest-chart-header')).not.toBeNull();
    view.unmount();
  });

  it('数据源不可用:第一行给引导 + 打开设置/刷新,不再有孤零零的「重试」', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    await flush(() => { controller().emitStatus({ kind: 'unavailable', message: '数据源不可用' }); });
    expect(view.text()).toContain(DICT_ZH['chart.status.unavailable']);
    expect(view.text()).toContain(DICT_ZH['chart.guide.unavailable']);
    expect(view.query('.dsh-invest-chart-guide-actions')).not.toBeNull();

    const actions = view.queryAll('.dsh-invest-chart-guide-action');
    expect(actions.map((button) => button.textContent)).toEqual([
      DICT_ZH['chart.action.settings'],
      DICT_ZH['chart.action.refresh'],
    ]);

    // jsdom 的 reload 只会打印一行 "not implemented",不会真的导航;这里只覆盖点击路径。
    await flush(() => { (actions[1] as HTMLButtonElement).click(); });
    view.unmount();
  });

  it('「打开设置」直接打开 dialog;unresolved 也有引导', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    await flush(() => { controller().emitStatus({ kind: 'unresolved', symbol: 'FOO:bar' }); });
    expect(view.text()).toContain(DICT_ZH['chart.guide.unresolved']);

    const settings = view.queryAll('.dsh-invest-chart-guide-action')[0] as HTMLButtonElement;
    await flush(() => { settings.click(); });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    view.unmount();
  });

  it('下单面板的设置事件直接打开交易账户页', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    await flush(() => { window.dispatchEvent(new CustomEvent(OPEN_TRADING_SETTINGS_EVENT)); });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    const tradingTab = [...document.querySelectorAll('.dsh-invest-dialog-tab')]
      .find((tab) => tab.textContent === DICT_ZH['prefs.tab.trading']);
    expect(tradingTab?.getAttribute('aria-selected')).toBe('true');
    view.unmount();
  });

  it('Vela 扩展跟着 DSH locale,而不是 navigator', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t, locale: 'zh' }));
    await settle();
    expect(currentVelaExtensionsBridge()?.locale()).toBe('zh');
    view.unmount();
  });

  it('ready 时不显示状态文案,也不显示引导按钮', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    await flush(() => { controller().emitStatus({ kind: 'ready', bars: 1 }); });
    expect(view.text()).not.toContain(DICT_ZH['chart.status.ready']);
    expect(view.query('.dsh-invest-chart-guide-actions')).toBeNull();
    view.unmount();
  });
});

describe('动作的注册与注销', () => {
  it('挂载时六个动作都在表里,卸载后一个都不留', async () => {
    // 设置请求永不结算:这条断言的是「动作同步注册」,设置晚到引发的重渲染不属于它,
    // 而让它在 act 之外发生只会刷一屏警告。
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)], undefined, () => new Promise<FetchResponseLike>(() => {}));
    const shell = getShell()!;
    const view = mount(createElement(ChartPage, { t }));

    // 同步注册:还没等文档读完,动作就已经进了宿主看得见的那张表。
    for (const name of [
      'chart.get_state',
      'chart.screenshot',
      'chart.set_symbol',
      'chart.set_timeframe',
      'chart.run_script',
      'chart.apply_script',
    ]) {
      expect(shell.actions.get(name), name).toBeDefined();
    }

    await settle();
    view.unmount();
    for (const name of [
      'chart.get_state',
      'chart.screenshot',
      'chart.set_symbol',
      'chart.set_timeframe',
      'chart.run_script',
      'chart.apply_script',
    ]) {
      expect(shell.actions.get(name), name).toBeUndefined();
    }
  });

  it('动作读到的是当前控制器(挂载前 ui-not-ready,挂载后能读文档)', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)], undefined, () => new Promise<FetchResponseLike>(() => {}));
    const shell = getShell()!;
    const view = mount(createElement(ChartPage, { t }));

    // 控制器还没造:动作给出可重试的 ui-not-ready,而不是空结果。
    await expect(shell.actions.get('chart.get_state')?.run({}))
      .rejects.toMatchObject({ code: 'ui-not-ready' });

    await settle();
    const result = await shell.actions.get('chart.get_state')?.run({});
    expect(result).toMatchObject({ revision: 3, source: 'file' });
    view.unmount();
  });
});

describe('卸载', () => {
  it('刷新(卸载再挂载)会重新读文档并重新造控制器', async () => {
    const shell = mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    void shell;
    const first = mount(createElement(ChartPage, { t }));
    await settle();
    expect(fake.created).toHaveLength(1);
    first.unmount();
    // 清理是异步的(先 flush 再 stop/destroy),所以等一轮微任务再断言。
    await settle();
    expect(controller().calls.destroy).toBe(1);

    const second = mount(createElement(ChartPage, { t }));
    await settle();
    expect(fake.created).toHaveLength(2);
    second.unmount();
  });

  it('文档还没回来就卸载:不会再造控制器,也不会报错', async () => {
    let resolveRead: ((value: FetchResponseLike) => void) | undefined;
    mountShell(new TestCtx(), {
      WebSocketImpl: SilentSocket as unknown as new (url: string) => WebSocketLike,
      fetchImpl: () => new Promise<FetchResponseLike>((resolve) => { resolveRead = resolve; }),
    });

    const view = mount(createElement(ChartPage, { t }));
    view.unmount();
    resolveRead?.(okDocument(DEFAULT_CHART_DOCUMENT));
    await settle();
    expect(fake.created).toHaveLength(0);
  });
});

describe('布局菜单', () => {
  it('打开布局 popover;选预设/切同步都调控制器;onWorkspaceChange 更新计数', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    await flush(() => { window.dispatchEvent(new Event(OPEN_LAYOUT_EVENT)); });
    expect(document.querySelector('.dsh-invest-layout-popover')).not.toBeNull();
    const preset = document.querySelector<HTMLButtonElement>('[data-layout="g2x2"]')!;
    await flush(() => { preset.click(); });
    expect(controller().calls.layouts).toContain('g2x2');
    expect(document.querySelector('.dsh-invest-layout-popover')).toBeNull();
    await flush(() => { window.dispatchEvent(new Event(OPEN_LAYOUT_EVENT)); });
    const toggle = document.querySelector<HTMLButtonElement>('[role="switch"]')!;
    await flush(() => { toggle.click(); });
    expect(controller().calls.sync).toContainEqual(['symbol', true]);
    await flush(() => { document.querySelectorAll<HTMLButtonElement>('.dsh-invest-layout-custom-cell')[1]!.click(); });
    await flush(() => { document.querySelector<HTMLButtonElement>('.dsh-invest-layout-custom-button[data-primary="true"]')!.click(); });
    expect(document.querySelector('.dsh-invest-layout-popover')).toBeNull();
    await flush(() => {
      (controller().options['onWorkspaceChange'] as (info: WorkspaceInfo) => void)({
        id: 'g2x2', label: '4', rows: 2, cols: 2, cells: 4, sync: {},
      });
    });
    view.unmount();
  });
});

describe('工作区菜单', () => {
  it('保存当前布局、列出、应用、删除', async () => {
    fake.workspaceState = { layout: '1' };
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    await flush(() => { (view.query('.dsh-invest-chart-workspace') as HTMLButtonElement).click(); });
    const items = document.querySelectorAll<HTMLButtonElement>('.dsh-invest-workspace-item');
    await flush(() => { items[1]!.click(); });
    await settle();
    await flush(() => { items[3]!.click(); });
    const apply = document.querySelectorAll<HTMLButtonElement>('.dsh-invest-workspace-apply');
    expect(apply.length).toBeGreaterThan(0);
    await flush(() => { apply[0]!.click(); });
    expect(controller().calls.applied.length).toBe(1);
    view.unmount();
  });
});

describe('工作区列表', () => {
  it('读取已保存布局、应用、删除、新建', async () => {
    const doc = {
      ...DEFAULT_CHART_DOCUMENT,
      extensions: {
        dshInvest: {
          workspaceLayouts: [
            { id: 'ws_a', name: 'Layout A', updatedAt: 1, state: { layout: '1' } },
          ],
        },
      },
    };
    mountTestShell([okDocument(doc)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    await flush(() => { (view.query('.dsh-invest-chart-workspace') as HTMLButtonElement).click(); });
    await flush(() => { document.querySelectorAll<HTMLButtonElement>('.dsh-invest-workspace-item')[3]!.click(); });
    const apply = document.querySelector<HTMLButtonElement>('.dsh-invest-workspace-apply')!;
    await flush(() => { apply.click(); });
    expect(controller().calls.applied).toHaveLength(1);

    await flush(() => { (view.query('.dsh-invest-chart-workspace') as HTMLButtonElement).click(); });
    const items = document.querySelectorAll<HTMLButtonElement>('.dsh-invest-workspace-item');
    await flush(() => { items[0]!.click(); });
    expect(controller().calls.layouts).toContain('1');

    await flush(() => { (view.query('.dsh-invest-chart-workspace') as HTMLButtonElement).click(); });
    await flush(() => { document.querySelectorAll<HTMLButtonElement>('.dsh-invest-workspace-item')[3]!.click(); });
    const remove = document.querySelector<HTMLButtonElement>('.dsh-invest-workspace-delete')!;
    await flush(() => { remove.click(); });
    view.unmount();
  });
});

describe('布局弹窗开关', () => {
  it('同一个 topbar 事件第二次到达时关闭', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    await flush(() => { window.dispatchEvent(new Event(OPEN_LAYOUT_EVENT)); });
    expect(document.querySelector('.dsh-invest-layout-popover')).not.toBeNull();
    await flush(() => { window.dispatchEvent(new Event(OPEN_LAYOUT_EVENT)); });
    expect(document.querySelector('.dsh-invest-layout-popover')).toBeNull();
    view.unmount();
  });
});

describe('布局弹窗定位', () => {
  it('按 topbar 触发的实际位置落在按钮下方', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    const root = view.query('.dsh-invest-chart-root') as HTMLElement;
    const trigger = document.createElement('button');
    trigger.className = 'vela-widget-action-left';
    document.body.appendChild(trigger);
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 1000, height: 700, right: 1000, bottom: 700, x: 0, y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
      left: 200, top: 30, width: 34, height: 30, right: 234, bottom: 60, x: 200, y: 30,
      toJSON: () => ({}),
    } as DOMRect);
    await flush(() => { window.dispatchEvent(new Event(OPEN_LAYOUT_EVENT)); });
    const popover = document.querySelector<HTMLElement>('.dsh-invest-layout-popover')!;
    expect(popover.style.left).toBe('200px');
    expect(popover.style.top).toBe('64px');
    trigger.remove();
    view.unmount();
  });
});

describe('workspace 状态存储', () => {
  it('控制器拿到 Vela storage 适配器;get/set 走 chart.json', async () => {
    const calls: string[] = [];
    mountTestShell([
      okDocument(DEFAULT_CHART_DOCUMENT),
      okDocument({ ...DEFAULT_CHART_DOCUMENT, workspace: { layout: '1' } }),
      okDocument({ ...DEFAULT_CHART_DOCUMENT, workspace: { layout: '1' } }),
    ]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    const storage = controller().options['workspaceStorage'] as {
      get(): Promise<string | null>;
      set(key: string, value: string): Promise<void>;
    };
    expect(storage).toBeDefined();
    calls.push(String(await storage.get()));
    await storage.set('dsh-invest-workspace', JSON.stringify({ layout: '1' }));
    expect(JSON.parse(calls[0]!).layout).toBe('1');
    view.unmount();

    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const bare = mount(createElement(ChartPage, { t }));
    await settle();
    const bareStorage = controller().options['workspaceStorage'] as { get(): Promise<string | null> };
    await expect(bareStorage.get()).resolves.toBeNull();
    bare.unmount();
  });
});

describe('扩展桥的失败路径', () => {
  it('回放调速写设置失败:第一行给出保存失败', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)], undefined, (init) => {
      if ((init?.method ?? 'GET') === 'PUT') throw new Error('磁盘满');
      return okSettings();
    });
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    currentVelaExtensionsBridge()!.saveReplayInterval(500);
    await settle();
    expect(view.text()).toContain(interpolate(DICT_ZH['chart.notice.saveFailed'], { message: '磁盘满' }));
    view.unmount();
  });
});

describe('设置对话框:打开、读取失败与保存', () => {
  /**
   * 点一下并把这次点击引发的异步链(设置 PUT/GET)在 act 作用域里跑完。
   *
   * 只 `click()` 然后断言会让 React 的后续 setState 落在 act 之外 —— 测试能过,
   * 但控制台会刷一屏 act 警告,而警告里藏着的才是真问题。
   */
  const press = async (element: Element | null): Promise<void> => {
    await flush(async () => {
      (element as HTMLElement | null)?.click();
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    });
  };

  /** portal 在 document.body 里,所以查询走 document。 */
  const q = (selector: string): HTMLElement => {
    const found = document.querySelector(selector);
    if (found === null) throw new Error(`找不到 ${selector}`);
    return found as HTMLElement;
  };

  afterEach(() => {
    // 失败用例可能留下一个 portal。
    document.body.innerHTML = '';
  });

  it('点齿轮打开对话框;Esc 关闭', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    await press(view.query('.dsh-invest-chart-settings'));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(q('.dsh-invest-dialog').getAttribute('aria-modal')).toBe('true');

    // 关于页的「检查更新」走壳的设置客户端(这里是同一个注入的 fetch)。
    await press([...document.querySelectorAll('.dsh-invest-dialog-tab')].at(-1) ?? null);
    await press(q('.dsh-invest-dialog-update .dsh-invest-dialog-button'));
    expect(q('.dsh-invest-dialog-update').textContent).toContain('检查更新失败');

    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    view.unmount();
  });

  it('设置读取失败:图表照常画,对话框给出可读错误;重试后恢复', async () => {
    let settingsCalls = 0;
    mountTestShell(
      [okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'COINBASE.HOST:BTC-USD' })],
      undefined,
      () => {
        settingsCalls += 1;
        return settingsCalls === 1 ? failed() : okSettings();
      },
    );
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    // fail open:框架、画布与降级前的当前源都在。
    expect(view.query('.dsh-invest-chart-canvas')).not.toBeNull();
    expect(controller().options['symbol']).toBe('COINBASE.HOST:BTC-USD');
    expect(view.query('.dsh-invest-chart-provider')?.textContent).toContain('COINBASE.HOST');

    await press(view.query('.dsh-invest-chart-settings'));
    expect(q('.dsh-invest-dialog-state').textContent)
      .toContain(interpolate(DICT_ZH['prefs.loadFailed'], { message: '磁盘不可读' }));

    await press(q('.dsh-invest-dialog-state .dsh-invest-dialog-button'));
    await settle();
    expect(document.querySelectorAll('.dsh-invest-dialog-tab')).toHaveLength(6);
    view.unmount();
  });

  it('保存:PUT 整份设置,图表切到当前源并把 ticker 折成该源写法', async () => {
    let put: InvestSettings | undefined;
    mountTestShell(
      [okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'BINANCE.HOST:BTCUSDT' })],
      undefined,
      (init) => {
        if ((init?.method ?? 'GET') === 'PUT') {
          put = JSON.parse(String(init?.body)) as InvestSettings;
          return okSettings(put);
        }
        return okSettings(DEFAULT_SETTINGS);
      },
    );
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    expect(view.query('.dsh-invest-chart-provider')?.textContent).toContain('BINANCE.HOST');

    await press(view.query('.dsh-invest-chart-settings'));
    const tabs = [...document.querySelectorAll('.dsh-invest-dialog-tab')] as HTMLElement[];
    await press(tabs[3] ?? null);
    // 第四行(Coinbase)的「设为当前」:前三行是 binance / testnet / 永续。
    const use = [...document.querySelectorAll('.dsh-invest-dialog-use')] as HTMLElement[];
    await press(use[3] ?? null);
    const footer = [...document.querySelectorAll('.dsh-invest-dialog-footer .dsh-invest-dialog-button')] as HTMLElement[];
    await press(footer.at(-1) ?? null);

    expect(put?.activeProvider).toBe('coinbase');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(controller().getState().symbol).toBe('COINBASE.HOST:BTC-USD');
    expect(view.query('.dsh-invest-chart-provider')?.textContent).toContain('COINBASE.HOST');
    view.unmount();
  });

  it('保存成功但切图失败:设置已存,错误在状态行可见', async () => {
    let put = false;
    mountTestShell(
      [okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'BINANCE.HOST:BTCUSDT' })],
      undefined,
      (init) => {
        if ((init?.method ?? 'GET') === 'PUT') put = true;
        return okSettings(put
          ? normalizeSettings({ activeProvider: 'coinbase' })
          : DEFAULT_SETTINGS);
      },
    );
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    fake.failSetSymbol = true;

    await press(view.query('.dsh-invest-chart-settings'));
    const tabs = [...document.querySelectorAll('.dsh-invest-dialog-tab')] as HTMLElement[];
    await press(tabs[3] ?? null);
    const use = [...document.querySelectorAll('.dsh-invest-dialog-use')] as HTMLElement[];
    await press(use[3] ?? null);
    const footer = [...document.querySelectorAll('.dsh-invest-dialog-footer .dsh-invest-dialog-button')] as HTMLElement[];
    await press(footer.at(-1) ?? null);

    expect(put).toBe(true);
    // 设置已经保存,所以对话框关闭;切图失败折成状态行上的一条可读告警。
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(view.text()).toContain('交易所拒绝了这个标的');
    view.unmount();
  });

  it('保存失败:对话框留在原地显示原因,图表不切换', async () => {
    mountTestShell(
      [okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'BINANCE.HOST:BTCUSDT' })],
      undefined,
      (init) => ((init?.method ?? 'GET') === 'PUT' ? failed() : okSettings(DEFAULT_SETTINGS)),
    );
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    await press(view.query('.dsh-invest-chart-settings'));
    const footer = [...document.querySelectorAll('.dsh-invest-dialog-footer .dsh-invest-dialog-button')] as HTMLElement[];
    await press(footer.at(-1) ?? null);

    expect(q('.dsh-invest-dialog-error').textContent).toContain('保存失败');
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(controller().getState().symbol).toBe('BINANCE.HOST:BTCUSDT');
    view.unmount();
  });

  it('设置晚到:自定义数据源在控制器建好之后补注册,并解开挂起的加载', async () => {
    let release: ((response: FetchResponseLike) => void) | undefined;
    const custom = normalizeSettings({
      custom: [{ id: 'myapi', label: 'My API', urlTemplate: 'https://example.test/bars' }],
    });
    mountTestShell(
      [okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'MYAPI.HOST:BTC' })],
      undefined,
      () => new Promise<FetchResponseLike>((resolve) => { release = resolve; }),
    );
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    // 控制器已经建好,但设置还没到:provider 列表里还没有自定义源。
    expect(providerIdsSeen.at(-1)).toEqual([]);

    await flush(async () => {
      release?.(okSettings(custom));
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    });
    expect(controller().calls.ensureProviders.at(-1)).toEqual(['binance', 'binance-testnet', 'binancefutures', 'coinbase', 'hyperliquid', 'myapi']);
    view.unmount();
  });
});


describe('交易入口', () => {
  it('右上角交易按钮打开投资策略 tab,不把当前页面切走', async () => {
    /*
     * 这条钉住的是「回不去图表」那个缺陷的修法:交易工作区在**另一个** tab 里。
     * 断言两件事 —— 打开的是 STRATEGY_TAB_ID,以及本页路径仍是 chart。
     */
    const ctx = new TestCtx();
    const opened: string[] = [];
    ctx.provide('sidebarRight', { openTab: (kind: string) => opened.push(kind) });
    const shell = mountShell(ctx, {
      WebSocketImpl: SilentSocket as unknown as new (url: string) => WebSocketLike,
      fetchImpl: async (input) => input.includes('/settings') ? okSettings() : okDocument(DEFAULT_CHART_DOCUMENT),
    });
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    const button = view.query('.dsh-invest-chart-trade');
    expect(button).not.toBeNull();
    await flush(() => { button!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });

    expect(opened).toEqual([STRATEGY_TAB_ID]);
    expect(shell.getSnapshot().path).toBe('chart');
    view.unmount();
  });
});

describe('tickerForProvider', () => {
  it('把主流 ticker 折成各数据源写法;自定义源保持原样', () => {
    expect(tickerForProvider('binance', 'BTC')).toBe('BTCUSDT');
    expect(tickerForProvider('binancefutures', 'BTC-USD')).toBe('BTCUSDT');
    expect(tickerForProvider('direct:binance', 'BTC-USD')).toBe('BTCUSDT');
    expect(tickerForProvider('coinbase', 'BTCUSDT')).toBe('BTC-USD');
    expect(tickerForProvider('hyperliquid', 'BTC-USD')).toBe('BTC');
    expect(tickerForProvider('myapi', 'BTC-USD')).toBe('BTC-USD');
    expect(tickerForProvider('binance', '')).toBe('');
  });
});


describe('工作区发布', () => {
  const clipboard = (writeText: () => Promise<void>): void => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  };

  it('复制成功时给出已复制提示', async () => {
    fake.workspaceState = { layout: '1' };
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    clipboard(async () => { /* copied */ });
    await flush(() => { (view.query('.dsh-invest-chart-workspace') as HTMLButtonElement).click(); });
    await flush(() => { document.querySelectorAll<HTMLButtonElement>('.dsh-invest-workspace-item')[2]!.click(); });
    await settle();
    expect(view.text()).toContain('已复制');
    view.unmount();
  });

  it('剪贴板失败时给出失败提示', async () => {
    fake.workspaceState = { layout: '1' };
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    clipboard(async () => { throw new Error('denied'); });
    await flush(() => { (view.query('.dsh-invest-chart-workspace') as HTMLButtonElement).click(); });
    await flush(() => { document.querySelectorAll<HTMLButtonElement>('.dsh-invest-workspace-item')[2]!.click(); });
    await settle();
    expect(view.text()).toContain('发布失败');
    view.unmount();
  });

  it('读取布局失败时菜单退回空列表', async () => {
    mountTestShell([failed()]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    await flush(() => { (view.query('.dsh-invest-chart-workspace') as HTMLButtonElement).click(); });
    await settle();
    expect(document.querySelectorAll('.dsh-invest-workspace-apply')).toHaveLength(0);
    view.unmount();
  });
});

describe('插件 venue', () => {
  /** 一个带 venue 的插件源。 */
  const tencent = {
    id: 'tencent',
    label: '腾讯行情',
    assetClass: 'equity',
    marketType: 'stock',
    venue: { id: 'tencent', timeframes: ['1', 'D'], maxLimit: 320 },
  };

  it('/sources 的 venue 进 provider 表,周期表进 host adapter', async () => {
    mountTestShell(
      [okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'TENCENT.HOST:600519' })],
      undefined,
      undefined,
      [tencent, { id: 'meta-only', label: '元数据源' }],
    );
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    expect(providerIdsSeen.at(-1)).toContain('tencent');
    expect(createHostProvider('tencent').info().supportedTimeframes).toEqual(['1', 'D']);
    view.unmount();
  });

  it('插件源读取失败:图表照常画,只是少一个 provider', async () => {
    mountTestShell(
      [okDocument(DEFAULT_CHART_DOCUMENT)],
      undefined,
      undefined,
      [],
      true,
    );
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    expect(view.query('.dsh-invest-chart-canvas')).not.toBeNull();
    expect(controller().getState().symbol).toBe('BINANCE:BTCUSDT');
    view.unmount();
  });

  it('保存时没有显式换源:标的仍是 TENCENT,不会被改写成 BINANCE.HOST', async () => {
    let put: InvestSettings | undefined;
    mountTestShell(
      [okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'TENCENT.HOST:600519' })],
      undefined,
      (init) => {
        if ((init?.method ?? 'GET') === 'PUT') {
          put = JSON.parse(String(init?.body)) as InvestSettings;
          return okSettings(put);
        }
        return okSettings(DEFAULT_SETTINGS);
      },
      [tencent],
    );
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    await flush(async () => {
      (view.query('.dsh-invest-chart-settings') as HTMLButtonElement).click();
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    });
    const footer = [...document.querySelectorAll('.dsh-invest-dialog-footer .dsh-invest-dialog-button')] as HTMLElement[];
    await flush(async () => {
      footer.at(-1)?.click();
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    });

    expect(put?.activeProvider).toBe('binance');
    expect(controller().getState().symbol).toBe('TENCENT.HOST:600519');
    view.unmount();
  });
});

describe('多图：slug 与 flush 句柄', () => {
  it('给了 slug 后所有文档请求都打 /charts/{slug}，不再碰 /chart', async () => {
    const urls: string[] = [];
    mountShell(new TestCtx(), {
      WebSocketImpl: SilentSocket as unknown as new (url: string) => WebSocketLike,
      fetchImpl: async (input) => {
        urls.push(input);
        if (input.includes('/settings')) return okSettings();
        if (input.includes('/sources')) return { ok: true, status: 200, json: async () => ({ sources: [] }) };
        return okDocument(DEFAULT_CHART_DOCUMENT);
      },
    });
    const view = mount(createElement(ChartPage, { slug: 'btc-1h', t }));
    await settle();

    expect(urls).toContain('/dsh-invest/charts/btc-1h');
    expect(urls).not.toContain('/dsh-invest/chart');
    view.unmount();
  });

  it('registerFlush：挂载后交出函数，卸载后收回 undefined', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const seen: Array<(() => Promise<void>) | undefined> = [];
    const view = mount(createElement(ChartPage, {
      t,
      registerFlush: (fn: (() => Promise<void>) | undefined) => { seen.push(fn); },
    }));
    await settle();

    const flushFn = seen.at(-1);
    expect(typeof flushFn).toBe('function');
    // 排空一次不该抛：它等的是画线同步与 workspace 写入队列（都可能是空的）。
    await flushFn?.();

    view.unmount();
    expect(seen.at(-1)).toBeUndefined();
  });
});
