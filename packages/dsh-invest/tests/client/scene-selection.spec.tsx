// @vitest-environment jsdom
/**
 * 插件页「场景选择」段：读数、权重、样本与逐候选参与开关。
 *
 * @module tests/client/scene-selection
 */

import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SceneSelection } from '../../src/client/components/scene-selection.tsx';
import { createLocaleSource, type LocaleSource } from '../../src/client/locale-source.ts';
import { DICT_EN, interpolate } from '../../src/client/i18n.ts';
import type { ScenesApi } from '../../src/client/scenes-api.ts';
import type { SceneReport } from '../../src/shared/invest/scene.ts';
import { TestLocale } from './helpers/harness.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

const copy = (key: keyof typeof DICT_EN, params?: Record<string, string | number>): string =>
  interpolate(DICT_EN[key], params);

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.innerHTML = '';
});

/** 语言面。 */
function localeOf(): LocaleSource {
  const source = createLocaleSource();
  source.set(new TestLocale());
  return source;
}

/** 一个场景读数。 */
function report(): SceneReport {
  return {
    id: 'market:global',
    version: 1,
    title: { zh: '全球行情', en: 'Global quotes' },
    next: 'a:x',
    reason: 'max-utility',
    candidates: [
      {
        source: 'a:x',
        weight: 0.6,
        n: 10,
        okRate: 0.9,
        p50Ms: 120,
        excluded: false,
        blocked: false,
        lastError: null,
        lastSampleAt: 1,
      },
      {
        source: 'b:y',
        weight: 0.4,
        n: 0,
        okRate: null,
        p50Ms: null,
        excluded: true,
        configured: false,
        blocked: false,
        lastError: { code: 'upstream-error', at: 1 },
        lastSampleAt: null,
      },
    ],
  };
}

/** 一个客户端。 */
function apiOf(overrides: Partial<ScenesApi> = {}): ScenesApi {
  return {
    list: vi.fn(async () => ({ scenes: [report()], mode: 'auto' as const })),
    setExcluded: vi.fn(async () => {}),
    ...overrides,
  };
}

describe('SceneSelection', () => {
  it('渲染场景、候选、权重与样本读数', async () => {
    const api = apiOf();
    mounted = mount(createElement(SceneSelection, { localeSource: localeOf(), api }));
    await flush(() => {});
    expect(mounted.text()).toContain('Global quotes');
    expect(mounted.text()).toContain('a:x');
    expect(mounted.text()).toContain(copy('pluginPage.sceneWeight', { weight: 60 }));
    expect(mounted.text()).toContain(copy('pluginPage.sceneSamples', { n: 10, ok: 90 }));
    expect(mounted.text()).toContain(copy('pluginPage.sceneNext', { source: 'a:x' }));
    expect(mounted.text()).toContain(copy('pluginPage.sceneReason.maxUtility'));
    expect(mounted.text()).toContain(copy('pluginPage.sceneLastError', { code: 'upstream-error' }));
    expect(mounted.text()).toContain(copy('pluginPage.sceneUnconfigured'));
    expect(mounted.queryAll('[data-candidate]')).toHaveLength(2);
  });

  it('关闭「参与选择」调用 setExcluded(true)，并把本地状态改掉', async () => {
    const setExcluded = vi.fn(async () => {});
    const api = apiOf({ setExcluded });
    mounted = mount(createElement(SceneSelection, { localeSource: localeOf(), api }));
    await flush(() => {});
    const first = mounted.queryAll('[role="switch"]')[0] as HTMLButtonElement;
    await flush(() => { first.click(); });
    expect(setExcluded).toHaveBeenCalledWith('market:global', 'a:x', true);
    const after = mounted.queryAll('[role="switch"]')[0] as HTMLButtonElement;
    expect(after.getAttribute('aria-checked')).toBe('false');
  });

  it('排除写入失败时给出可读错误，不把整段判成读失败', async () => {
    const api = apiOf({ setExcluded: vi.fn(async () => { throw new Error('write boom'); }) });
    mounted = mount(createElement(SceneSelection, { localeSource: localeOf(), api }));
    await flush(() => {});
    await flush(() => { (mounted!.queryAll('[role="switch"]')[0] as HTMLButtonElement).click(); });
    expect(mounted.query('[data-testid="plugin-scenes-write-error"]')?.textContent)
      .toContain(copy('pluginPage.sceneToggleFailed', { message: 'write boom' }));
    expect(mounted.text()).toContain('Global quotes');
  });

  it('空场景给说明', async () => {
    const api = apiOf({ list: vi.fn(async () => ({ scenes: [], mode: 'auto' as const })) });
    mounted = mount(createElement(SceneSelection, { localeSource: localeOf(), api }));
    await flush(() => {});
    expect(mounted.text()).toContain(copy('pluginPage.scenesEmpty'));
  });

  it('declared 模式禁用开关并说明', async () => {
    const api = apiOf({ list: vi.fn(async () => ({ scenes: [report()], mode: 'declared' as const })) });
    mounted = mount(createElement(SceneSelection, { localeSource: localeOf(), api }));
    await flush(() => {});
    expect(mounted.text()).toContain(copy('pluginPage.scenesDeclared'));
    for (const element of mounted.queryAll('[role="switch"]')) {
      expect((element as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('读取失败给说明与重试', async () => {
    let fail = true;
    const list = vi.fn(async () => {
      if (fail) throw new Error('read boom');
      return { scenes: [report()], mode: 'auto' as const };
    });
    mounted = mount(createElement(SceneSelection, { localeSource: localeOf(), api: { list, setExcluded: vi.fn() } }));
    await flush(() => {});
    expect(mounted.text()).toContain(copy('pluginPage.scenesFailed', { message: 'read boom' }));
    fail = false;
    const retry = mounted.query('button') as HTMLButtonElement;
    await flush(() => { retry.click(); });
    expect(list).toHaveBeenCalledTimes(2);
    expect(mounted.text()).toContain('Global quotes');
  });
});
