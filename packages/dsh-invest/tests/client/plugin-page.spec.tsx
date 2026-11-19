// @vitest-environment jsdom
/**
 * 插件页上的三块投资贡献:头部动作、workbench 总览、provider 行页。
 *
 * 这一支钉住四件事:
 *  1. 按钮只在该去的时候画(subject 含内核行、包已启用、真的有 layout 能力);
 *  2. 三个 provider 包 × 两种宿主组合的行页 key 都登记了,其它源不登记;
 *  3. 总览的两条读取各有「数据 / 可重试的失败说明」,不落进永恒转圈;
 *  4. 行页只画这个包的配置视图,保存走同一份 `ProviderConfigEditor`。
 * @module tests/client/plugin-page
 */

import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import {
  CONFIGURABLE_PROVIDERS,
  OpenInvestAction,
  ProviderRowPage,
  WORKBENCH_BUNDLE,
  WorkbenchOverview,
  createOpenInvest,
  installPluginPage,
  type OpenInvestSeat,
  type PluginPageBindings,
} from '../../src/client/plugin-page.tsx';
import { createLocaleSource, type LocaleSource } from '../../src/client/locale-source.ts';
import { createInvestSettings, type InvestSettingsStore } from '../../src/client/settings.ts';
import { DICT_EN, interpolate } from '../../src/client/i18n.ts';
import type { ProviderConfigApi, ProviderConfigList } from '../../src/client/provider-config-api.ts';
import type { ProviderStatusApi } from '../../src/client/provider-status-api.ts';
import type { ProviderStatusList } from '../../src/shared/provider-status.ts';
import type { ProviderConfigView } from '../../src/shared/provider-config.ts';
import type { ClientCtx } from '../../src/client/types.ts';
import type { WebSocketLike } from '../../src/client/channel/client.ts';
import { mountShell, type FetchLike } from '../../src/client/shell.ts';
import { DEFAULT_PREFS } from '../../src/shared/prefs.ts';
import { TestCtx, TestLocale } from './helpers/harness.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

const packages = [...CONFIGURABLE_PROVIDERS];

/** 英文文案(TestLocale 默认 en);按字典 key 取,改文案不用改断言。 */
const copy = (key: keyof typeof DICT_EN, params?: Record<string, string | number>): string =>
  interpolate(DICT_EN[key], params);
const PROVIDER = packages[0]!;

afterEach(() => {
  document.body.innerHTML = '';
});

/** 语言面:真 TestLocale,只用来给 `t` 一个来源。 */
function localeOf(): LocaleSource {
  const source = createLocaleSource();
  source.set(new TestLocale());
  return source;
}

/** 可观察的「能不能打开」座位。 */
function seatOf(initial = true): OpenInvestSeat & { openCalls: number; set(next: boolean): void } {
  let open = initial;
  const listeners = new Set<() => void>();
  const seat = {
    openCalls: 0,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => open,
    open() { seat.openCalls += 1; },
    set(next: boolean) {
      open = next;
      for (const listener of [...listeners]) listener();
    },
  };
  return seat;
}

/** 一份 provider 视图。 */
function viewOf(id: string, plugin: string, overrides: Partial<ProviderConfigView> = {}): ProviderConfigView {
  return {
    id,
    label: { zh: id, en: id },
    plugin,
    fields: [
      { key: 'apiKey', label: { zh: 'API Key', en: 'API Key' }, kind: 'secret', env: 'DEMO_KEY' },
    ],
    values: {},
    secrets: { apiKey: { configured: false } },
    configured: false,
    writable: true,
    ...overrides,
  };
}

/** provider 配置客户端替身。 */
function apiOf(views: readonly ProviderConfigView[], failure?: string): ProviderConfigApi & { writes: unknown[] } {
  const writes: unknown[] = [];
  return {
    writes,
    list: async (): Promise<ProviderConfigList> => {
      if (failure !== undefined) throw new Error(failure);
      return { providers: [...views], errors: [] };
    },
    read: async (id: string) => {
      const found = views.find((entry) => entry.id === id);
      if (found === undefined) throw new Error('missing');
      return found;
    },
    write: async (id, values) => {
      writes.push({ id, values });
      const found = views.find((entry) => entry.id === id) ?? viewOf(id, 'x');
      return { ...found, configured: true };
    },
  };
}

/** provider 状态客户端替身。 */
function statusOf(list: ProviderStatusList): ProviderStatusApi {
  return { list: async () => list };
}

/** 只有一个包的 venue 归属。 */
function statusWith(
  packageName: string,
  venues: readonly string[],
  options: { configured?: boolean; charts?: number; watchlist?: number; health?: ProviderStatusList['providers'][number]['health'] } = {},
): ProviderStatusList {
  return {
    revision: 1,
    providers: [{
      package: packageName,
      venues: [...venues],
      configs: ['x'],
      datasets: [],
      configured: options.configured ?? true,
      writable: true,
      inUse: { charts: options.charts ?? 0, watchlist: options.watchlist ?? 0 },
      ...(options.health === undefined ? {} : { health: options.health }),
    }],
    errors: [],
  };
}

/** 组件需要的绑定。 */
function bindingsOf(overrides: Partial<PluginPageBindings> = {}): PluginPageBindings {
  return {
    localeSource: localeOf(),
    settings: createInvestSettings(),
    open: seatOf(),
    ...overrides,
  };
}

/** 只改一项偏好的设置 store。 */
function settingsWith(patch: { pinToSidebar?: boolean }): InvestSettingsStore {
  return {
    subscribe: () => () => { /* 本用例不改偏好 */ },
    getSnapshot: () => ({ ...DEFAULT_PREFS, status: 'ready', writable: true, ...patch }),
    attach: () => () => { /* 不接宿主 */ },
    set: () => { /* 不写 */ },
  };
}

/** 静默 socket:这一页不开数据流,只需要壳能建起来。 */
class SilentSocket implements WebSocketLike {
  private readonly listeners = new Map<string, Array<(event: unknown) => void>>();

  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  send(): void { /* 本用例不上行 */ }

  close(): void { /* 同上 */ }
}

/** 挂一个壳(它的单例会被 `createOpenInvest` 读到)。 */
function withShell(): ReturnType<typeof mountShell> {
  const fetchImpl: FetchLike = async () => ({
    ok: true,
    status: 200,
    json: async () => ({}),
    text: async () => '{}',
  });
  return mountShell(new TestCtx(), {
    WebSocketImpl: SilentSocket as unknown as new (url: string) => WebSocketLike,
    fetchImpl,
    log: { name: 'test', warn: () => { /* 断言行为,不断言日志 */ }, info: () => { /* 同上 */ }, error: () => { /* 同上 */ }, debug: () => { /* 同上 */ } },
  });
}

/** 一次性把组件挂起来并卸载。 */
function withView(element: ReactElement, check: (view: Mounted) => void | Promise<void>): void | Promise<void> {
  const view = mount(element);
  try {
    const result = check(view);
    if (result instanceof Promise) return result.finally(() => { view.unmount(); });
    view.unmount();
    return undefined;
  } catch (error) {
    view.unmount();
    throw error;
  }
}

/** 一个含内核行的 bundle subject。 */
function subjectOf(options: { enabled?: boolean; rows?: readonly { rowId: string; moduleName: string }[] } = {}): unknown {
  return {
    kind: 'bundle',
    pkg: {
      name: WORKBENCH_BUNDLE,
      enabled: options.enabled ?? true,
      rows: options.rows ?? [
        { rowId: 'dsh-invest', moduleName: 'dsh-invest' },
        { rowId: PROVIDER, moduleName: PROVIDER },
      ],
    },
  };
}

describe('打开投资按钮', () => {
  test('含内核行、已启用、能打开时出现', async () => {
    const bindings = bindingsOf();
    await withView(createElement(OpenInvestAction, { subject: subjectOf(), bindings }), (view) => {
      expect(view.query('button')).not.toBeNull();
      expect(view.text()).toContain(copy('pluginPage.openInvest'));
      (view.query('button') as HTMLButtonElement).click();
    });
  });

  test('没启用 / 不含内核行 / 打不开 都不画', async () => {
    const seat = seatOf();
    const bindings = bindingsOf({ open: seat });
    const cases: unknown[] = [
      subjectOf({ enabled: false }),
      subjectOf({ rows: [{ rowId: PROVIDER, moduleName: PROVIDER }] }),
      { kind: 'row', pkg: { name: WORKBENCH_BUNDLE, enabled: true, rows: [] } },
      undefined,
    ];
    for (const subject of cases) {
      await withView(createElement(OpenInvestAction, { subject, bindings }), (view) => {
        expect(view.query('button')).toBeNull();
      });
    }
    // 能力撤回:同一个组件重渲染后按钮消失。
    const view = mount(createElement(OpenInvestAction, { subject: subjectOf(), bindings }));
    expect(view.query('button')).not.toBeNull();
    await flush(() => { seat.set(false); });
    expect(view.query('button')).toBeNull();
    view.unmount();
  });

  test('点击走座位,不是自己发明导航', async () => {
    const seat = seatOf();
    await withView(createElement(OpenInvestAction, { subject: subjectOf(), bindings: bindingsOf({ open: seat }) }), (view) => {
      (view.query('button') as HTMLButtonElement).click();
    });
    expect(seat.openCalls).toBe(1);
  });
});

describe('安装', () => {
  test('登记头部动作、workbench 总览与 3 个 provider × 2 种组合的行页', () => {
    const ctx = new TestCtx();
    installPluginPage(ctx as unknown as ClientCtx, {
      localeSource: localeOf(),
      settings: createInvestSettings(),
      warn: () => { /* 诊断在这一层不断言 */ },
    });
    expect(ctx.slots.optionsOf('plugins.detail.actions')?.id).toBe('dsh-invest/open-invest');
    expect(ctx.slots.optionsOfKey('plugins.bundle.config', WORKBENCH_BUNDLE)?.key).toBe(WORKBENCH_BUNDLE);
    expect(ctx.slots.keysOf('plugins.row.config').sort()).toEqual(
      packages.flatMap((name) => [`${WORKBENCH_BUNDLE}#${name}`, `${name}#${name}`]).sort(),
    );
    // 没有配置后端的源不登记:齿轮打开不能是空页。
    expect(ctx.slots.keysOf('plugins.row.config').some((key) => key.includes('provider-sina'))).toBe(false);
  });

  test('二次安装不重复登记', () => {
    const ctx = new TestCtx();
    const deps = {
      localeSource: localeOf(),
      settings: createInvestSettings(),
      warn: () => { /* 探测失败只报警 */ },
    };
    installPluginPage(ctx as unknown as ClientCtx, deps);
    installPluginPage(ctx as unknown as ClientCtx, deps);
    expect(ctx.slots.countOf('plugins.detail.actions')).toBe(1);
    expect(ctx.slots.keysOf('plugins.row.config')).toHaveLength(packages.length * 2);
    ctx.disposeAll();
    expect(ctx.slots.countOf('plugins.detail.actions')).toBe(0);
  });

  test('layout 到达前不提供打开能力,到达后才提供', () => {
    withShell();
    const ctx = new TestCtx();
    const seat = createOpenInvest(ctx as unknown as ClientCtx, createInvestSettings(), () => { /* 不断言日志 */ });
    expect(seat.getSnapshot()).toBe(false);
    ctx.provide('layout', { selectPanel: () => { /* 记录在别的用例 */ } });
    expect(seat.getSnapshot()).toBe(true);
  });

  test('pinToSidebar 开着时切左栏面板,不导航', () => {
    withShell();
    const calls: Array<string | null> = [];
    const ctx = new TestCtx();
    const seat = createOpenInvest(ctx as unknown as ClientCtx, createInvestSettings(), () => { /* 同上 */ });
    ctx.provide('layout', { selectPanel: (id: string | null) => { calls.push(id); } });
    seat.open();
    expect(calls).toEqual(['dsh-invest']);
  });

  test('pinToSidebar 关着时回对话,并导航到上次那页', () => {
    const shell = withShell();
    const calls: Array<string | null> = [];
    const ctx = new TestCtx();
    const settings = settingsWith({ pinToSidebar: false });
    const seat = createOpenInvest(ctx as unknown as ClientCtx, settings, () => { /* 同上 */ });
    ctx.provide('layout', { selectPanel: (id: string | null) => { calls.push(id); } });
    shell.setPage('home', (() => null) as never);
    window.localStorage.setItem('dsh-invest:path:v1', 'home');
    seat.open();
    expect(calls).toEqual([null]);
    expect(shell.getSnapshot().path).toBe('home');
  });
});

describe('workbench 总览', () => {
  test('画出数据源数量、配置比例与存储状态', async () => {
    const bindings = bindingsOf({
      providerConfigs: apiOf([
        viewOf('a', PROVIDER, { configured: true }),
        viewOf('b', 'other', {}),
      ]),
      health: async () => ({ venues: 42, storage: 'ready', version: '0.0.0' }),
      providerStatus: statusOf({
        revision: 1,
        providers: [
          { package: 'a', venues: ['a'], configs: ['a'], datasets: [], configured: true, writable: true, inUse: { charts: 0, watchlist: 0 } },
          { package: 'b', venues: [], configs: [], datasets: ['b:rows'], configured: false, writable: false, inUse: { charts: 0, watchlist: 0 } },
        ],
        errors: [],
      }),
    });
    await withView(createElement(WorkbenchOverview, { view: 'page', bindings }), async (view) => {
      await flush(async () => { await Promise.resolve(); });
      expect(view.text()).toContain(copy('pluginPage.venuesValue', { count: 42 }));
      expect(view.text()).toContain(copy('pluginPage.providersValue', { configured: 1, total: 2 }));
      // 数据源按包数（含只有一个 dataset 的包）。
      expect(view.text()).toContain(copy('pluginPage.sourcesValue', { count: 2, configured: 1 }));
      expect(view.text()).toContain(copy('pluginPage.storageReady'));
      expect(view.text()).toContain(copy('pluginPage.openInvest'));
    });
  });

  test('读取失败给可重试说明,重试后再读', async () => {
    let attempts = 0;
    const bindings = bindingsOf({
      providerConfigs: {
        list: async () => {
          attempts += 1;
          if (attempts === 1) throw new Error('boom');
          return { providers: [viewOf('a', PROVIDER)], errors: [] };
        },
        read: async () => viewOf('a', PROVIDER),
        write: async () => viewOf('a', PROVIDER),
      },
      health: async () => { throw new Error('down'); },
    });
    await withView(createElement(WorkbenchOverview, { view: 'page', bindings }), async (view) => {
      await flush(async () => { await Promise.resolve(); });
      expect(view.text()).toContain(copy('pluginPage.providersFailed', { message: 'boom' }));
      // 两条读取各有一个重试;这里点「数据源配置」那一条(排在后)。
      const retries = view.queryAll('button').filter((one) => one.textContent === copy('pluginPage.retry'));
      expect(retries).toHaveLength(2);
      await flush(() => { (retries[1] as HTMLButtonElement).click(); });
      expect(view.text()).toContain(copy('pluginPage.providersValue', { configured: 0, total: 1 }));
    });
  });

  test('view 不是 page 时返回空', async () => {
    const bindings = bindingsOf();
    await withView(createElement(WorkbenchOverview, { view: 'summary', bindings }), (view) => {
      expect(view.text()).toBe('');
    });
  });
});

describe('provider 行页', () => {
  test('只画这个包的配置视图', async () => {
    const bindings = bindingsOf({
      providerConfigs: apiOf([
        viewOf('mine', PROVIDER, {
          configured: true,
          secrets: { apiKey: { configured: true, masked: '••••wxyz' } },
        }),
        viewOf('theirs', 'other', {}),
      ]),
      providerStatus: statusOf(statusWith(PROVIDER, ['binance', 'binance-testnet'], { charts: 2, watchlist: 3 })),
    });
    await withView(createElement(ProviderRowPage, { view: 'page', packageName: PROVIDER, bindings }), async (view) => {
      await flush(async () => { await Promise.resolve(); });
      expect(view.query('[data-provider="mine"]')).not.toBeNull();
      expect(view.query('[data-provider="theirs"]')).toBeNull();
      expect(view.text()).toContain('API Key');
      // 状态行:已配置 + 掩码(不出现完整值)。
      expect(view.text()).toContain(copy('providerPage.configuredMasked', { masked: '••••wxyz' }));
      // 归属与用量:两个 venue,两张图在用。
      expect(view.text()).toContain(copy('providerPage.statusVenues', { count: 2 }));
      expect(view.text()).toContain(copy('providerPage.statusInUseCharts', { count: 2 }));
      expect(view.text()).toContain(copy('providerPage.statusInUseWatchlist', { count: 3 }));
    });
  });

  test('没有视图时明说没有可配置项', async () => {
    const bindings = bindingsOf({ providerConfigs: apiOf([viewOf('other', 'other')]) });
    await withView(createElement(ProviderRowPage, { view: 'page', packageName: PROVIDER, bindings }), async (view) => {
      await flush(async () => { await Promise.resolve(); });
      expect(view.text()).toContain(copy('providerPage.empty'));
    });
  });

  test('保存走同一份编辑器:secret 留空不改', async () => {
    const view = viewOf('mine', PROVIDER);
    const api = apiOf([view]);
    await withView(createElement(ProviderRowPage, { view: 'page', packageName: PROVIDER, bindings: bindingsOf({ providerConfigs: api }) }), async (container) => {
      await flush(async () => { await Promise.resolve(); });
      // 未配置时说明会从哪个环境变量读,而不是只给一个空输入框。
      expect(container.text()).toContain(copy('providerPage.envFallback', { env: 'DEMO_KEY' }));
      const save = container.queryAll('button').find((one) => one.textContent === copy('prefs.providers.save'));
      expect(save).toBeDefined();
      await flush(() => { (save as HTMLButtonElement).click(); });
      // secret 没填 ⇒ 不写这个字段;写请求仍然发出(空的 values)。
      expect(api.writes).toEqual([{ id: 'mine', values: {} }]);
      expect(container.text()).toContain(copy('prefs.providers.saved'));
    });
  });

  test('最近失败比成功更新时显示失败原因;只有成功时只显示时间', async () => {
    const failing = bindingsOf({
      providerConfigs: apiOf([viewOf('mine', PROVIDER)]),
      providerStatus: statusOf(statusWith(PROVIDER, ['binance'], {
        health: { lastSuccess: 100, lastError: { at: 200, message: 'upstream 429', venue: 'binance' } },
      })),
    });
    await withView(createElement(ProviderRowPage, { view: 'page', packageName: PROVIDER, bindings: failing }), async (view) => {
      await flush(async () => { await Promise.resolve(); });
      const line = view.query('[data-testid="plugin-provider-last-error"]');
      expect(line).not.toBeNull();
      expect(line?.textContent).toContain('upstream 429');
      expect(line?.textContent).toContain('binance');
    });

    const healthy = bindingsOf({
      providerConfigs: apiOf([viewOf('mine', PROVIDER)]),
      providerStatus: statusOf(statusWith(PROVIDER, ['binance'], { health: { lastSuccess: 1 } })),
    });
    await withView(createElement(ProviderRowPage, { view: 'page', packageName: PROVIDER, bindings: healthy }), async (view) => {
      await flush(async () => { await Promise.resolve(); });
      expect(view.query('[data-testid="plugin-provider-last-error"]')).toBeNull();
      const prefix = copy('providerPage.statusLastSuccess', { time: '00:00' }).replace('00:00', '');
      expect(view.text()).toContain(prefix);
    });
  });

  test('运行状态读失败时说明并给重试,配置表单仍然可用', async () => {
    const statusApi: ProviderStatusApi = { list: async () => { throw new Error('status down'); } };
    const bindings = bindingsOf({
      providerConfigs: apiOf([viewOf('mine', PROVIDER)]),
      providerStatus: statusApi,
    });
    await withView(createElement(ProviderRowPage, { view: 'page', packageName: PROVIDER, bindings }), async (view) => {
      await flush(async () => { await Promise.resolve(); });
      expect(view.text()).toContain(copy('providerPage.statusFailed', { message: 'status down' }));
      // 状态是补充信息:它坏了不该带走 API Key 与 Save。
      expect(view.text()).toContain('API Key');
      expect(view.queryAll('button').some((one) => one.textContent === copy('prefs.providers.save'))).toBe(true);
    });
  });

  test('读取失败给重试,不在原地转圈', async () => {
    const api = apiOf([], 'network down');
    await withView(createElement(ProviderRowPage, { view: 'page', packageName: PROVIDER, bindings: bindingsOf({ providerConfigs: api }) }), async (view) => {
      await flush(async () => { await Promise.resolve(); });
      expect(view.text()).toContain('network down');
      expect(view.queryAll('button').some((one) => one.textContent === copy('pluginPage.retry'))).toBe(true);
    });
  });
});
