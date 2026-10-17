/**
 * `ChartPage`:两阶段渲染(先框架、后数据)与端口接线。
 *
 * 真 Vela 在这里是必须缺席的 —— 页面认识的是 `createVelaController` 这个工厂,
 * 所以整份 `vela-controller.ts` 被替换掉,页面自己的行为(首帧画了什么、文档读失败
 * 怎么标、动作什么时候注册/注销、状态行怎么读)才是这一层的断言对象。
 *
 * 壳用**真的** `mountShell` + 替身 fetch:动作表、文档客户端与 epoch 全走真代码,
 * 于是「页面注册的五个动作真的进了宿主看得见的那张表」不是靠 mock 声称的。
 *
 * @module tests/client/chart/page
 */

import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** 工厂替身造出来的控制器账本(`vi.hoisted`:mock 工厂早于文件里的声明执行)。 */
const fake = vi.hoisted(() => ({
  created: [] as unknown[],
  /** `hostProviders.binance.lastAsOf()` 的返回值。 */
  asOf: undefined as number | undefined,
}));

vi.mock('../../../src/client/chart/vela-controller.ts', () => {
  /** 端口的最小替身:记调用 + 允许用例推状态/画线。 */
  class FakeController {
    readonly element: HTMLElement;
    readonly options: Record<string, unknown>;
    readonly calls = {
      mount: 0,
      destroy: 0,
      retry: 0,
      setDrawings: [] as unknown[],
      addStudy: [] as unknown[],
    };

    private statusListeners = new Set<(status: unknown) => void>();
    private drawingListeners = new Set<(drawings: unknown[]) => void>();

    constructor(element: HTMLElement, options: Record<string, unknown>) {
      this.element = element;
      this.options = options;
    }

    mount(element: HTMLElement): void {
      this.calls.mount += 1;
      this.element.ownerDocument.defaultView?.queueMicrotask(() => {
        this.element.dispatchEvent(new Event('fake-mounted'));
      });
      void element;
    }

    destroy(): void {
      this.calls.destroy += 1;
    }

    getState(): unknown {
      return { symbol: 'BINANCE:BTCUSDT', timeframe: '60', bars: [], drawings: [] };
    }

    async setSymbol(): Promise<void> {
      /* 页面不直接调它 */
    }

    async setTimeframe(): Promise<void> {
      /* 页面不直接调它 */
    }

    async runScript(): Promise<unknown> {
      return { plots: [] };
    }

    async addStudy(study: unknown): Promise<void> {
      this.calls.addStudy.push(study);
    }

    onDrawingsChange(callback: (drawings: unknown[]) => void): () => void {
      this.drawingListeners.add(callback);
      return () => { this.drawingListeners.delete(callback); };
    }

    drawings(): unknown[] {
      return [];
    }

    setDrawings(drawings: unknown[]): void {
      this.calls.setDrawings.push(drawings);
    }

    onStatus(callback: (status: unknown) => void): () => void {
      this.statusListeners.add(callback);
      return () => { this.statusListeners.delete(callback); };
    }

    retry(): void {
      this.calls.retry += 1;
    }

    emitStatus(status: unknown): void {
      for (const listener of [...this.statusListeners]) listener(status);
    }

    emitDrawings(drawings: unknown[]): void {
      for (const listener of [...this.drawingListeners]) listener(drawings);
    }
  }

  return {
    createVelaController: (element: HTMLElement, options: Record<string, unknown>) => {
      const controller = new FakeController(element, options);
      fake.created.push(controller);
      return controller;
    },
    createVelaProviders: () => ({ binance: () => ({}) }),
    hostProviders: {
      binance: { lastAsOf: () => fake.asOf },
      coinbase: { lastAsOf: () => fake.asOf },
      hyperliquid: { lastAsOf: () => fake.asOf },
    },
    readDocumentTheme: () => 'light',
  };
});

import { ChartPage } from '../../../src/client/components/chart-page.tsx';
import type { WebSocketLike } from '../../../src/client/channel/client.ts';
import { DICT_ZH } from '../../../src/client/i18n.ts';
import { interpolate } from '../../../src/client/i18n.ts';
import { getShell, mountShell, type FetchLike, type FetchResponseLike, type Shell } from '../../../src/client/shell.ts';
import { DEFAULT_CHART_DOCUMENT, type ChartDocument } from '../../../src/shared/document.ts';
import { TestCtx } from '../helpers/harness.ts';
import { flush, mount } from '../helpers/kit.ts';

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

/** 挂一个真壳,并记下 fetch 的调用。 */
function mountTestShell(responses: FetchResponseLike[]): {
  shell: Shell;
  fetchCalls: number;
} {
  let calls = 0;
  const fetchImpl: FetchLike = async () => {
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
  };
}

/** 一个已经挂好的控制器替身。 */
interface FakeControllerLike {
  element: HTMLElement;
  options: Record<string, unknown>;
  calls: {
    mount: number;
    destroy: number;
    retry: number;
    setDrawings: unknown[];
    addStudy: unknown[];
  };
  emitStatus(status: unknown): void;
  emitDrawings(drawings: unknown[]): void;
}

/** 最近造出来的控制器。 */
function controller(): FakeControllerLike {
  return fake.created.at(-1) as FakeControllerLike;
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
  fake.created.length = 0;
  fake.asOf = undefined;
});

afterEach(() => {
  getShell()?.dispose();
  vi.unstubAllGlobals();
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
    expect(view.query('.dsh-invest-chart-status')).not.toBeNull();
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
    expect(created.calls.mount).toBe(1);
    expect(created.options['symbol']).toBe('COINBASE:BTC-USD');
    expect(created.options['timeframe']).toBe('D');
    expect(created.options['theme']).toBe('light');
    expect((created.options['drawings'] as unknown[]).length).toBe(1);
    expect((created.options['studies'] as unknown[]).length).toBe(1);
    // 文档是权威:控制器自己不再重放一遍 setDrawings/addStudy。
    expect(created.calls.setDrawings).toHaveLength(0);
    expect(created.calls.addStudy).toHaveLength(0);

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

describe('数据来源徽标', () => {
  it('公共数据源 → 直连', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    expect(view.text()).toContain(DICT_ZH['chart.source.direct']);
    expect(view.text()).not.toContain(DICT_ZH['chart.source.host']);
    view.unmount();
  });

  it('宿主适配器 → 宿主缓存 · asOf', async () => {
    fake.asOf = 1729000000000;
    mountTestShell([okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'BINANCE.HOST:BTCUSDT' })]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    expect(view.text()).toContain(DICT_ZH['chart.source.host']);
    expect(view.text()).not.toContain(DICT_ZH['chart.source.direct']);
    expect(view.text()).toContain('asOf');
    expect(view.text()).toContain(new Date(1729000000000).toISOString());
    view.unmount();
  });

  it('宿主适配器还没成功过 → 只有"宿主缓存",没有 asOf', async () => {
    fake.asOf = undefined;
    mountTestShell([okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'COINBASE.HOST:BTC-USD' })]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    expect(view.text()).toContain(DICT_ZH['chart.source.host']);
    expect(view.text()).not.toContain('asOf');
    view.unmount();
  });

  it('未知 venue 的 .HOST: 标的 → 宿主缓存,但不瞎猜 asOf', async () => {
    fake.asOf = 1;
    mountTestShell([okDocument({ ...DEFAULT_CHART_DOCUMENT, symbol: 'KRAKEN.HOST:BTCUSD' })]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    expect(view.text()).toContain(DICT_ZH['chart.source.host']);
    expect(view.text()).not.toContain('asOf');
    view.unmount();
  });
});

describe('状态行与重试', () => {
  it('loading → ready', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    expect(view.text()).toContain(DICT_ZH['chart.status.loading']);

    await flush(() => { controller().emitStatus({ kind: 'ready', bars: 42 }); });
    expect(view.text()).toContain(DICT_ZH['chart.status.ready']);
    view.unmount();
  });

  it('数据源不可用 → 出现"重试",点它调 controller.retry()', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    await flush(() => { controller().emitStatus({ kind: 'unavailable', message: '数据源不可用' }); });
    expect(view.text()).toContain(DICT_ZH['chart.status.unavailable']);
    const retry = view.query('.dsh-invest-chart-retry');
    expect(retry).not.toBeNull();
    expect(retry?.textContent).toBe(DICT_ZH['chart.status.retry']);

    await flush(() => {
      (retry as HTMLButtonElement).click();
    });
    expect(controller().calls.retry).toBe(1);
    view.unmount();
  });

  it('无法解析标的 → 也提供重试(重试的是解析)', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();

    await flush(() => { controller().emitStatus({ kind: 'unresolved', symbol: 'FOO:bar' }); });
    expect(view.text()).toContain(DICT_ZH['chart.status.unresolved']);
    expect(view.query('.dsh-invest-chart-retry')).not.toBeNull();
    view.unmount();
  });

  it('ready 时没有重试按钮', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const view = mount(createElement(ChartPage, { t }));
    await settle();
    await flush(() => { controller().emitStatus({ kind: 'ready', bars: 1 }); });
    expect(view.query('.dsh-invest-chart-retry')).toBeNull();
    view.unmount();
  });
});

describe('动作的注册与注销', () => {
  it('挂载时五个动作都在表里,卸载后一个都不留', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
    const shell = getShell()!;
    const view = mount(createElement(ChartPage, { t }));

    // 同步注册:还没等文档读完,动作就已经进了宿主看得见的那张表。
    for (const name of [
      'chart.get_state',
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
      'chart.set_symbol',
      'chart.set_timeframe',
      'chart.run_script',
      'chart.apply_script',
    ]) {
      expect(shell.actions.get(name), name).toBeUndefined();
    }
  });

  it('动作读到的是当前控制器(挂载前 ui-not-ready,挂载后能读文档)', async () => {
    mountTestShell([okDocument(DEFAULT_CHART_DOCUMENT)]);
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
