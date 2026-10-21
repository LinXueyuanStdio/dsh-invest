/**
 * 数据源偏好对话框:三个 tab、保存/校验、以及更新检查的四种状态。
 *
 * 组件 portal 到 `document.body`(见它的文件头),所以查询走 `document`,不是
 * `mount()` 的容器 —— 这也顺带钉住「覆盖层不在图表容器里」这条。
 * @module tests/client/chart/preferences
 */

import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PreferencesDialog } from '../../../src/client/components/preferences-dialog.tsx';
import { DICT_ZH, interpolate } from '../../../src/client/i18n.ts';
import {
  DEFAULT_SETTINGS,
  MAX_CUSTOM_PROVIDERS,
  normalizeSettings,
  type InvestSettings,
} from '../../../src/shared/settings.ts';
import type { UpdateCheckResult } from '../../../src/shared/about.ts';
import type { TradingApi } from '../../../src/client/trading-api.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

/** 断言用的中文翻译。 */
const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

/** 一份带自定义源的设置。 */
function baseSettings(): InvestSettings {
  return normalizeSettings({
    custom: [{ id: 'myapi', label: 'My API', urlTemplate: 'https://example.test/bars', enabled: true }],
  });
}

/** 渲染结果。 */
interface Rendered {
  view: Mounted;
  onSave: ReturnType<typeof vi.fn>;
  onClose: ReturnType<typeof vi.fn>;
  onRetry: ReturnType<typeof vi.fn>;
  checkUpdate: ReturnType<typeof vi.fn>;
}

/** 渲染对话框(portal 到 body)。 */
function render(overrides: {
  settings?: InvestSettings | undefined;
  error?: string;
  onSave?: (next: InvestSettings) => Promise<InvestSettings>;
  checkUpdate?: () => Promise<UpdateCheckResult>;
  loadSources?: () => Promise<readonly import('../../../src/shared/sources.ts').PluginSourceInfo[]>;
  trading?: TradingApi;
} = {}): Rendered {
  const onSave = vi.fn(overrides.onSave ?? (async (next: InvestSettings) => next));
  const onClose = vi.fn();
  const onRetry = vi.fn();
  const checkUpdate = vi.fn(overrides.checkUpdate ?? (async (): Promise<UpdateCheckResult> => ({
    ok: true,
    current: '0.1.0',
    upToDate: true,
  })));
  const loadSources = vi.fn(overrides.loadSources ?? (async () => []));
  // 显式传 `settings: undefined` 才是「还没读到」;不传 = 用默认设置。
  const explicit = 'settings' in overrides;
  const settings = explicit ? overrides.settings : baseSettings();
  const view = mount(createElement(PreferencesDialog, {
    t,
    ...(settings === undefined ? {} : { settings }),
    ...(overrides.error === undefined ? {} : { error: overrides.error }),
    onRetry,
    onClose,
    onSave,
    checkUpdate,
    loadSources,
    ...(overrides.trading === undefined ? {} : { trading: overrides.trading }),
    version: '1.2.3',
    build: '2026-01-01 00:00:00',
  }));
  return { view, onSave, onClose, onRetry, checkUpdate };
}

/** document 查询(portal)。 */
function q<T extends Element = HTMLElement>(selector: string): T {
  const found = document.querySelector(selector);
  if (found === null) throw new Error(`找不到 ${selector}`);
  return found as T;
}

/** document 查询全部。 */
function qa(selector: string): HTMLElement[] {
  return [...document.querySelectorAll(selector)] as HTMLElement[];
}

/** 输入框写值(绕过 React 对 value setter 的追踪)。 */
async function type(input: HTMLInputElement, value: string): Promise<void> {
  await flush(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** 下拉框写值。 */
async function choose(select: HTMLSelectElement, value: string): Promise<void> {
  await flush(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    setter?.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** 点一下。 */
async function click(element: Element | null): Promise<void> {
  await flush(() => { (element as HTMLElement).click(); });
}

/** 切到某个 tab。 */
async function tab(label: string): Promise<void> {
  const button = qa('.dsh-invest-dialog-tab').find((one) => one.textContent === label);
  await click(button ?? null);
}

/** 当前列表里的 provider 行。 */
function providerRows(): HTMLElement[] {
  return qa('.dsh-invest-dialog-provider');
}

/** 点保存。 */
async function save(): Promise<void> {
  const buttons = qa('.dsh-invest-dialog-footer .dsh-invest-dialog-button');
  await click(buttons.at(-1) ?? null);
}

afterEach(() => {
  // portal 由 unmount 清掉;这里兜底清空 body,免得失败用例把 DOM 留给下一条。
  document.body.innerHTML = '';
});

describe('结构与打开', () => {
  it('role=dialog + aria-modal,七个 tab,焦点在第一个控件上', async () => {
    const { view } = render();
    const dialog = q('[role="dialog"]');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-label')).toBe(DICT_ZH['prefs.title']);
    expect(qa('.dsh-invest-dialog-tab').map((one) => one.textContent))
      .toEqual([
        DICT_ZH['prefs.tab.general'],
        DICT_ZH['prefs.tab.replay'],
        DICT_ZH['prefs.tab.proxy'],
        DICT_ZH['prefs.tab.data'],
        DICT_ZH['prefs.tab.exchange'],
        DICT_ZH['prefs.tab.trading'],
        DICT_ZH['prefs.tab.about'],
      ]);
    expect(document.activeElement).toBe(qa('.dsh-invest-dialog-tab')[0]);
    expect(qa('[role="tab"]')[0]?.getAttribute('aria-selected')).toBe('true');
    // portal:对话框不在挂载容器里,而在 body 下。
    expect(view.container.contains(dialog)).toBe(false);
    view.unmount();
  });

  it('交易账户 tab 打开账户管理面板', async () => {
    const trading = {
      async readState() {
        return { accounts: { items: [], revision: 0 }, strategies: { items: [], revision: 0 }, runs: [] };
      },
      async listExecutors() {
        return [{ id: 'paper', modes: ['paper'] }];
      },
    } as unknown as TradingApi;
    render({ trading });
    await click(qa('.dsh-invest-dialog-tab').find((tab) => tab.textContent === '交易账户') ?? null);
    await flush(() => {});
    expect(q('[data-testid="provider-paper"]')).not.toBeNull();
    expect(q('[data-testid="provider-paper-connect"]').textContent).toContain('连接');
    expect(qa('.dsh-invest-dialog-footer')).toEqual([]);
  });

  it('取消 / 右上角关闭都调 onClose', async () => {
    const first = render();
    await click(qa('.dsh-invest-dialog-footer .dsh-invest-dialog-button')[0] ?? null);
    expect(first.onClose).toHaveBeenCalledTimes(1);
    first.view.unmount();

    const second = render();
    await click(q('.dsh-invest-dialog-close'));
    expect(second.onClose).toHaveBeenCalledTimes(1);
    second.view.unmount();
  });

  it('Esc 关闭,点遮罩关闭,点面板内部不关闭', async () => {
    const { view, onClose } = render();
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(onClose).toHaveBeenCalledTimes(1);

    await click(q('[data-testid="stub-modal-mask"]'));
    expect(onClose).toHaveBeenCalledTimes(2);
    // 面板内部的点击会冒泡到遮罩,但不能关闭。
    await click(q('.dsh-invest-dialog-section-title'));
    expect(onClose).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it('设置还没读到:画「正在读取」与重试;没有保存按钮', async () => {
    const { view, onRetry } = render({ settings: undefined });
    expect(q('.dsh-invest-dialog-state').textContent).toContain(DICT_ZH['prefs.loading']);
    expect(qa('.dsh-invest-dialog-footer')).toEqual([]);
    await click(q('.dsh-invest-dialog-state .dsh-invest-dialog-button'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('设置读取失败:画可读错误 + 重试', async () => {
    const { view, onRetry } = render({ settings: undefined, error: '磁盘不可读' });
    const text = q('.dsh-invest-dialog-state').textContent ?? '';
    expect(text).toContain(interpolate(DICT_ZH['prefs.loadFailed'], { message: '磁盘不可读' }));
    await click(q('.dsh-invest-dialog-state .dsh-invest-dialog-button'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    view.unmount();
  });
});

describe('通用页', () => {
  it('改紧凑布局,保存后带上 general', async () => {
    const { view, onSave } = render();
    await click(q<HTMLInputElement>('.dsh-invest-dialog-panel input[type="checkbox"]'));
    await save();
    const saved = onSave.mock.calls.at(-1)![0] as InvestSettings;
    expect(saved.general).toEqual({ compact: true });
    view.unmount();
  });

  it('恢复默认设置把草稿拉回出厂值', async () => {
    const { view, onSave } = render({
      settings: {
        ...DEFAULT_SETTINGS,
        general: { compact: true },
        replay: { intervalMs: 2000, autoPlay: true, watermark: false },
      },
    });
    await click(qa('.dsh-invest-dialog-actions .dsh-invest-dialog-button')[0]!);
    await save();
    const saved = onSave.mock.calls.at(-1)![0] as InvestSettings;
    expect(saved.general).toEqual(DEFAULT_SETTINGS.general);
    expect(saved.replay).toEqual(DEFAULT_SETTINGS.replay);
    view.unmount();
  });
});

describe('回放页', () => {
  it('改速度/自动播放/水印,保存后带上 replay', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.replay']);
    await choose(q<HTMLSelectElement>('.dsh-invest-dialog-panel select'), '500');
    const switches = qa('.dsh-invest-dialog-panel input[type="checkbox"]');
    await click(switches[0]!);
    await click(switches[1]!);
    await save();
    const saved = onSave.mock.calls.at(-1)![0] as InvestSettings;
    expect(saved.replay).toEqual({ intervalMs: 500, autoPlay: true, watermark: false });
    view.unmount();
  });
});

describe('代理页', () => {
  it('勾选 + 填地址,保存时把值交出去', async () => {
    const { view, onSave, onClose } = render();
    await tab(DICT_ZH['prefs.tab.proxy']);
    const checkbox = q<HTMLInputElement>('.dsh-invest-dialog-panel input[type="checkbox"]');
    await click(checkbox);
    const url = q<HTMLInputElement>('.dsh-invest-dialog-panel input:not([type="checkbox"])');
    await type(url, 'http://127.0.0.1:7890');
    await save();
    // 开关立即落盘一次;底部保存再提交完整草稿(带 URL)。
    expect(onSave).toHaveBeenCalledTimes(2);
    const saved = onSave.mock.calls[1]![0] as InvestSettings;
    expect(saved.proxy).toEqual({ enabled: true, url: 'http://127.0.0.1:7890' });
    expect(onClose).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('说明里写清「只作用于 Host 侧」与「SOCKS 不支持」', async () => {
    const { view } = render();
    await tab(DICT_ZH['prefs.tab.proxy']);
    const text = q('.dsh-invest-dialog-panel').textContent ?? '';
    expect(text).toContain(DICT_ZH['prefs.proxy.hint']);
    expect(text).toContain(DICT_ZH['prefs.proxy.socks']);
    view.unmount();
  });

  it('开关立即落盘;随后填非法地址,保存被本地拦下', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.proxy']);
    await click(q<HTMLInputElement>('.dsh-invest-dialog-panel input[type="checkbox"]'));
    expect(onSave).toHaveBeenCalledTimes(1);
    const url = q<HTMLInputElement>('.dsh-invest-dialog-panel input:not([type="checkbox"])');
    await type(url, 'socks5://127.0.0.1:1080');
    await save();
    // 第 2 次没有发出去:非法地址只留在对话框的错误里。
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(q('.dsh-invest-dialog-error').textContent).toBe(DICT_ZH['prefs.invalidProxy']);
    view.unmount();
  });

  it('开关自动落盘失败:错误显示在对话框里,状态仍可继续改', async () => {
    const { view } = render({ onSave: async () => { throw new Error('磁盘满'); } });
    await tab(DICT_ZH['prefs.tab.proxy']);
    await click(q<HTMLInputElement>('.dsh-invest-dialog-panel input[type="checkbox"]'));
    expect(q('.dsh-invest-dialog-error').textContent).toContain('磁盘满');
    expect(q('.dsh-invest-dialog')).not.toBeNull();
    view.unmount();
  });

  it('保存失败:错误留在对话框里,不关闭', async () => {
    const { view, onClose } = render({
      onSave: async () => { throw new Error('磁盘满'); },
    });
    await save();
    expect(q('.dsh-invest-dialog-error').textContent)
      .toContain(interpolate(DICT_ZH['prefs.saveFailed'], { message: '磁盘满' }));
    expect(onClose).not.toHaveBeenCalled();
    view.unmount();
  });
});

describe('金融数据页', () => {
  it('列出内置源与自定义源,并标出当前源', async () => {
    const { view } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    const rows = providerRows();
    expect(rows).toHaveLength(9);
    expect(rows[0]?.textContent).toContain('Binance');
    expect(rows[0]?.textContent).toContain(DICT_ZH['prefs.data.builtin']);
    expect(rows[0]?.getAttribute('data-active')).toBe('true');
    expect(rows[0]?.textContent).toContain(DICT_ZH['prefs.data.active']);
    // 永续是第 3 行,标的写法不能带连字符(Vela 的 provider 段只认 [A-Za-z0-9_.])。
    expect(rows[2]?.textContent).toContain('Binance 永续合约');
    expect(rows[2]?.textContent).toContain('BINANCEFUTURES.HOST');
    const custom = rows[5]!;
    expect(custom.textContent).toContain('myapi');
    expect(custom.textContent).toContain(DICT_ZH['prefs.data.custom']);
    // 契约说明在面板里。
    expect(q('.dsh-invest-dialog-panel').textContent).toContain(DICT_ZH['prefs.data.contract']);
    view.unmount();
  });

  it('改内置源的名称 / baseUrl / 启用状态,保存时带上', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    const row = providerRows()[0]!;
    const [checkbox, label, baseUrl] = [...row.querySelectorAll('input')] as HTMLInputElement[];
    await type(label!, 'Mirror');
    await type(baseUrl!, 'https://mirror.test');
    await click(checkbox!);
    await save();
    const saved = onSave.mock.calls[0]![0] as InvestSettings;
    expect(saved.builtins[0]).toMatchObject({
      id: 'binance',
      label: 'Mirror',
      baseUrl: 'https://mirror.test',
      enabled: false,
    });
    // 当前源被禁用 → 宿主会重选;对话框不改写草稿里的 active(保存结果以宿主为准)。
    view.unmount();
  });

  it('设为当前:把另一项标成当前', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    const coinbase = providerRows()[3]!;
    await click(coinbase.querySelector('.dsh-invest-dialog-use'));
    await save();
    expect((onSave.mock.calls[0]![0] as InvestSettings).activeProvider).toBe('coinbase');
    view.unmount();
  });

  it('显示其他 DSH 插件注册的数据源(只读)', async () => {
    const { view } = render({
      loadSources: async () => [{ id: 'plugin-x', label: 'Plugin X', description: '插件自己的行情' }],
    });
    await tab(DICT_ZH['prefs.tab.data']);
    const text = q('.dsh-invest-dialog-panel').textContent ?? '';
    expect(text).toContain(DICT_ZH['prefs.data.pluginTitle']);
    expect(text).toContain('Plugin X');
    expect(text).toContain('插件自己的行情');
    expect(qa('.dsh-invest-dialog-plugin')).toHaveLength(1);
    view.unmount();
  });

  it('插件数据源可以没有说明文字', async () => {
    const { view } = render({
      loadSources: async () => [{ id: 'plugin-x', label: 'Plugin X' }],
    });
    await tab(DICT_ZH['prefs.tab.data']);
    expect(qa('.dsh-invest-dialog-plugin')).toHaveLength(1);
    view.unmount();
  });

  it('插件数据源读取失败:显示可重试说明,点重试后恢复', async () => {
    let calls = 0;
    const { view } = render({
      loadSources: async () => {
        calls += 1;
        if (calls === 1) throw new Error('插件还没就绪');
        return [{ id: 'plugin-x', label: 'Plugin X' }];
      },
    });
    await flush(async () => { await Promise.resolve(); });
    await tab(DICT_ZH['prefs.tab.data']);
    expect(q('.dsh-invest-dialog-panel').textContent).toContain('插件还没就绪');
    await click(q('.dsh-invest-dialog-note-card .dsh-invest-dialog-button'));
    await flush(async () => { await Promise.resolve(); });
    expect(qa('.dsh-invest-dialog-plugin')).toHaveLength(1);
    view.unmount();
  });

  it('宿主源可选跟随全局 / 不使用 / 专用代理,保存时带上 proxy', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    const row = providerRows()[0]!;
    const select = row.querySelector('select') as HTMLSelectElement;
    await choose(select, 'custom');
    const inputs = [...row.querySelectorAll('input')] as HTMLInputElement[];
    // 启用开关 / label / baseUrl / 专用代理地址
    expect(inputs).toHaveLength(4);
    await type(inputs[3]!, 'http://127.0.0.1:7891');
    await save();
    const saved = onSave.mock.calls[0]![0] as InvestSettings;
    expect(saved.builtins[0]!.proxy).toEqual({ mode: 'custom', url: 'http://127.0.0.1:7891' });
    view.unmount();
  });

  it('浏览器直连源的启用开关能改并保存', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    const direct = providerRows()[6]!;
    await click(direct.querySelector('input[type="checkbox"]'));
    await save();
    const saved = onSave.mock.calls[0]![0] as InvestSettings;
    expect(saved.direct[0]).toMatchObject({ id: 'binance', enabled: false });
    view.unmount();
  });

  it('浏览器直连源也能设为当前,activeProvider 用 direct: 前缀', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    // 5 个宿主内置 + 1 个自定义 + 3 个直连;直连从第 6 个卡片开始。
    const direct = providerRows()[6]!;
    await click(direct.querySelector('.dsh-invest-dialog-use'));
    await save();
    expect((onSave.mock.calls[0]![0] as InvestSettings).activeProvider).toBe('direct:binance');
    view.unmount();
  });

  it('添加自定义源:填 id / 名称 / 模板 → 出现在列表里并能保存', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    const add = q('.dsh-invest-dialog-add');
    const [id, label, template] = [...add.querySelectorAll('input')] as HTMLInputElement[];
    await type(id!, 'EXTRA');
    await type(label!, 'Extra');
    await type(template!, 'https://extra.test/bars?symbol={ticker}');
    await click(add.querySelector('.dsh-invest-dialog-button'));
    expect(providerRows()).toHaveLength(10);
    expect(q('.dsh-invest-dialog-add').textContent).not.toContain(DICT_ZH['prefs.data.invalidId']);

    await save();
    const saved = onSave.mock.calls[0]![0] as InvestSettings;
    expect(saved.custom.at(-1)).toEqual({
      id: 'extra',
      label: 'Extra',
      urlTemplate: 'https://extra.test/bars?symbol={ticker}',
      enabled: true,
      proxy: { mode: 'global', url: '' },
    });
    view.unmount();
  });

  it('添加表单的校验:id 非法 / 重名 / 模板非法 / 超过上限', async () => {
    const many = normalizeSettings({
      custom: Array.from({ length: MAX_CUSTOM_PROVIDERS }, (_unused, index) => ({
        id: `p${index}`,
        urlTemplate: 'https://example.test/bars',
      })),
    });
    const { view } = render({ settings: many });
    await tab(DICT_ZH['prefs.tab.data']);
    const add = q('.dsh-invest-dialog-add');
    const [id, label, template] = [...add.querySelectorAll('input')] as HTMLInputElement[];
    const addButton = add.querySelector('.dsh-invest-dialog-button');

    await type(id!, 'BAD ID');
    await click(addButton);
    expect(q('.dsh-invest-dialog-add .dsh-invest-dialog-error').textContent)
      .toBe(DICT_ZH['prefs.data.invalidId']);

    await type(id!, 'binance');
    await click(addButton);
    expect(q('.dsh-invest-dialog-add .dsh-invest-dialog-error').textContent)
      .toBe(interpolate(DICT_ZH['prefs.data.duplicateId'], { id: 'binance' }));

    await type(id!, 'fresh');
    await type(template!, 'not a url');
    await click(addButton);
    expect(q('.dsh-invest-dialog-add .dsh-invest-dialog-error').textContent)
      .toBe(interpolate(DICT_ZH['prefs.invalidProvider'], { id: 'fresh' }));

    await type(template!, 'https://example.test/bars');
    await click(addButton);
    expect(q('.dsh-invest-dialog-add .dsh-invest-dialog-error').textContent)
      .toBe(interpolate(DICT_ZH['prefs.data.tooMany'], { max: MAX_CUSTOM_PROVIDERS }));
    // 名称留空时用 id(与宿主规整一致)。
    expect(providerRows()).toHaveLength(5 + MAX_CUSTOM_PROVIDERS + 3);
    view.unmount();
  });

  it('编辑自定义源的名称 / 模板,并把自定义源设为当前', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    const row = providerRows()[5]!;
    const [, label, template] = [...row.querySelectorAll('input')] as HTMLInputElement[];
    await type(label!, 'Renamed');
    await type(template!, 'https://example.test/bars?symbol={ticker}');
    await click(row.querySelector('.dsh-invest-dialog-use'));
    await save();
    const saved = onSave.mock.calls[0]![0] as InvestSettings;
    expect(saved.activeProvider).toBe('myapi');
    expect(saved.custom[0]).toEqual({
      id: 'myapi',
      label: 'Renamed',
      urlTemplate: 'https://example.test/bars?symbol={ticker}',
      enabled: true,
      proxy: { mode: 'global', url: '' },
    });
    view.unmount();
  });

  it('自定义源模板非法时保存被拦下', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    const template = [...providerRows()[5]!.querySelectorAll('input')][2] as HTMLInputElement;
    await type(template, 'nope');
    await save();
    expect(onSave).not.toHaveBeenCalled();
    expect(q('.dsh-invest-dialog-error').textContent)
      .toBe(interpolate(DICT_ZH['prefs.invalidProvider'], { id: 'myapi' }));
    view.unmount();
  });

  it('删除自定义源', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    await click(providerRows()[5]!.querySelector('.dsh-invest-dialog-remove'));
    expect(providerRows()).toHaveLength(8);
    await save();
    expect((onSave.mock.calls[0]![0] as InvestSettings).custom).toEqual([]);
    view.unmount();
  });

  it('宿主内置源的专用代理非法时保存被拦下', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    const row = providerRows()[0]!;
    await choose(row.querySelector('select') as HTMLSelectElement, 'custom');
    const inputs = [...row.querySelectorAll('input')] as HTMLInputElement[];
    await type(inputs[3]!, 'socks5://127.0.0.1:1080');
    await save();
    expect(onSave).not.toHaveBeenCalled();
    expect(q('.dsh-invest-dialog-error').textContent)
      .toBe(interpolate(DICT_ZH['prefs.invalidProviderProxy'], { id: 'binance' }));
    view.unmount();
  });

  it('自定义源的专用代理非法时保存被拦下', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    const row = providerRows()[5]!;
    await choose(row.querySelector('select') as HTMLSelectElement, 'custom');
    const inputs = [...row.querySelectorAll('input')] as HTMLInputElement[];
    await type(inputs[3]!, 'socks5://127.0.0.1:1080');
    await save();
    expect(onSave).not.toHaveBeenCalled();
    expect(q('.dsh-invest-dialog-error').textContent)
      .toBe(interpolate(DICT_ZH['prefs.invalidProviderProxy'], { id: 'myapi' }));
    view.unmount();
  });

  it('内置源的地址非法时保存被拦下', async () => {
    const { view, onSave } = render();
    await tab(DICT_ZH['prefs.tab.data']);
    const baseUrl = [...providerRows()[0]!.querySelectorAll('input')][2] as HTMLInputElement;
    await type(baseUrl, 'ftp://nope');
    await save();
    expect(onSave).not.toHaveBeenCalled();
    expect(q('.dsh-invest-dialog-error').textContent)
      .toBe(interpolate(DICT_ZH['prefs.invalidProvider'], { id: 'binance' }));
    view.unmount();
  });

  it('全部禁用时给出「拿不到行情」的说明', async () => {
    const allOff = normalizeSettings({
      builtins: [{ id: 'binance', enabled: false }, { id: 'binance-testnet', enabled: false }, { id: 'binancefutures', enabled: false }, { id: 'coinbase', enabled: false }, { id: 'hyperliquid', enabled: false }],
    });
    const { view } = render({ settings: allOff });
    await tab(DICT_ZH['prefs.tab.data']);
    expect(q('.dsh-invest-dialog-panel').textContent).toContain(DICT_ZH['prefs.data.empty']);
    view.unmount();
  });
});

describe('关于页', () => {
  it('版本 / 构建时间 / 许可证 / 作者 / 链接', async () => {
    const { view } = render();
    await tab(DICT_ZH['prefs.tab.about']);
    const panel = q('.dsh-invest-dialog-panel');
    expect(panel.textContent).toContain('v1.2.3');
    expect(panel.textContent).toContain('2026-01-01 00:00:00');
    expect(panel.textContent).toContain('MIT');
    expect(panel.textContent).toContain('兮尘');
    const hrefs = [...panel.querySelectorAll('a')].map((one) => one.getAttribute('href') ?? '');
    expect(hrefs.some((href) => href.includes('dsh-invest'))).toBe(true);
    expect(hrefs.some((href) => href.includes('CHANGELOG'))).toBe(true);
    expect(hrefs.some((href) => href.includes('issues'))).toBe(true);
    // 新窗口打开:不在插件页面里导航走。
    expect([...panel.querySelectorAll('a')].every((one) => one.getAttribute('target') === '_blank')).toBe(true);
    view.unmount();
  });

  it('检查更新:进行中 → 已是最新', async () => {
    let release: ((result: UpdateCheckResult) => void) | undefined;
    const { view } = render({
      checkUpdate: () => new Promise<UpdateCheckResult>((resolve) => { release = resolve; }),
    });
    await tab(DICT_ZH['prefs.tab.about']);
    const button = q('.dsh-invest-dialog-update .dsh-invest-dialog-button');
    await click(button);
    expect(button.textContent).toBe(DICT_ZH['prefs.about.checking']);
    expect((button as HTMLButtonElement).disabled).toBe(true);

    await flush(() => { release?.({ ok: true, current: '1.2.3', latest: 'v1.2.3', upToDate: true }); });
    expect(button.textContent).toBe(DICT_ZH['prefs.about.retry']);
    expect(q('.dsh-invest-dialog-update').textContent)
      .toContain(interpolate(DICT_ZH['prefs.about.upToDate'], { current: '1.2.3' }));
    view.unmount();
  });

  it('检查更新:发现新版本,带发布页链接', async () => {
    const { view } = render({
      checkUpdate: async () => ({
        ok: true,
        current: '1.2.3',
        latest: 'v1.4.0',
        url: 'https://github.com/x/releases/v1.4.0',
        upToDate: false,
      }),
    });
    await tab(DICT_ZH['prefs.tab.about']);
    await click(q('.dsh-invest-dialog-update .dsh-invest-dialog-button'));
    const panel = q('.dsh-invest-dialog-update');
    expect(panel.textContent).toContain(interpolate(DICT_ZH['prefs.about.newer'], { latest: 'v1.4.0' }));
    const link = panel.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://github.com/x/releases/v1.4.0');
    expect(link?.textContent).toBe(DICT_ZH['prefs.about.release']);
    view.unmount();
  });

  it('检查更新:没有发布页链接时只画版本', async () => {
    const { view } = render({
      checkUpdate: async () => ({ ok: true, current: '1.2.3', latest: 'v9.0.0', upToDate: false }),
    });
    await tab(DICT_ZH['prefs.tab.about']);
    await click(q('.dsh-invest-dialog-update .dsh-invest-dialog-button'));
    expect(q('.dsh-invest-dialog-update').querySelector('a')).toBeNull();
    view.unmount();
  });

  it('检查本身失败(ok:false)→ 画 message', async () => {
    const { view } = render({
      checkUpdate: async () => ({ ok: false, current: '1.2.3', message: 'GitHub 返回 HTTP 503' }),
    });
    await tab(DICT_ZH['prefs.tab.about']);
    await click(q('.dsh-invest-dialog-update .dsh-invest-dialog-button'));
    expect(q('.dsh-invest-dialog-update').textContent)
      .toContain(interpolate(DICT_ZH['prefs.about.failed'], { message: 'GitHub 返回 HTTP 503' }));
    view.unmount();
  });

  it('请求失败(reject)→ 画错误,按钮变成重试', async () => {
    const { view } = render({
      checkUpdate: async () => { throw new Error('offline'); },
    });
    await tab(DICT_ZH['prefs.tab.about']);
    await click(q('.dsh-invest-dialog-update .dsh-invest-dialog-button'));
    expect(q('.dsh-invest-dialog-update').textContent)
      .toContain(interpolate(DICT_ZH['prefs.about.failed'], { message: 'offline' }));
    expect(q('.dsh-invest-dialog-update .dsh-invest-dialog-button').textContent)
      .toBe(DICT_ZH['prefs.about.retry']);
    view.unmount();
  });
});
