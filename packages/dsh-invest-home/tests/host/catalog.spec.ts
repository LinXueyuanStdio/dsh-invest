/**
 * 期望目录与宿主卡片注册表的判据。
 *
 * 这些用例钉的是**合并语义**,不是某个实现细节:seed 只提供占位元数据,注册才让卡片可用;
 * 可用性每次现算(插件卸载后占位立即可见);disposer 只拥有自己那一次注册。宿主注册表
 * 一旦把这几条弄错,表现是「插件装了却永远占位」或「A 的清理删掉 B 的卡片」,而这两类
 * 事故在 HMR / 重装时序里必现。
 */

import { describe, expect, it, vi } from 'vitest';
import type { DatasetInfo, LocalizedText, SceneInfo } from 'dsh-invest';
import type { HomeCardRegistration } from '../../src/shared/cards.ts';
import { HOME_CARD_SEED } from '../../src/shared/catalog.ts';
import { createHomeCardRegistry } from '../../src/host/catalog.ts';

/** 两种语言同文的测试文案。 */
function text(value: string): LocalizedText {
  return { zh: value, en: value };
}

/** 一份已注册的 dataset 信息。 */
function dataset(id: string): DatasetInfo {
  return {
    id,
    title: text(id),
    control: false,
    minIntervalMs: 5000,
    // T2 之后 DatasetInfo 带版本与 schema 投影；老 provider 由核心补 `current: 1` + opaque。
    current: 1,
    versions: [1],
    schemas: 'opaque',
    hasSubscribe: false,
  };
}

/** 一份最小卡片注册。 */
function registration(
  id: string,
  overrides: Partial<HomeCardRegistration> = {},
): HomeCardRegistration {
  return {
    id,
    name: text(id),
    description: text(id),
    ...overrides,
  };
}

/** seed 对应的默认布局行。 */
function seedRows(): { id: string; enabled: boolean; span: 1 | 2 }[] {
  return HOME_CARD_SEED.map((one) => ({ id: one.id, enabled: true, span: one.defaultSpan }));
}

describe('期望目录', () => {
  it('seeds exactly the ten cards in order with spans', () => {
    expect(HOME_CARD_SEED.map((one) => one.id)).toEqual([
      'eastmoney:today',
      'eastmoney:hot-stocks',
      'eastmoney:hot-sectors',
      'eastmoney:limit-up',
      'tencent:turnover',
      'eastmoney:capital-flow',
      'tencent:global',
      'eastmoney:ma',
      'eastmoney:calendar',
      'eastmoney:data-center',
    ]);
    expect(HOME_CARD_SEED.map((one) => one.defaultSpan)).toEqual([2, 1, 1, 1, 1, 1, 1, 2, 1, 1]);
  });

  it('gives every card a namespaced id, bilingual copy and a 1-based default order', () => {
    expect(new Set(HOME_CARD_SEED.map((one) => one.id)).size).toBe(HOME_CARD_SEED.length);
    expect(HOME_CARD_SEED.map((one) => one.defaultOrder)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const card of HOME_CARD_SEED) {
      expect(card.id).toMatch(/^[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9._-]*$/);
      expect(card.name.zh.length).toBeGreaterThan(0);
      expect(card.name.en.length).toBeGreaterThan(0);
      expect(card.description.zh.length).toBeGreaterThan(0);
      expect(card.description.en.length).toBeGreaterThan(0);
      expect(card.provider.length).toBeGreaterThan(0);
    }
  });

  it('points the global card seed at the real sina dataset and its scene', () => {
    const card = HOME_CARD_SEED.find((one) => one.id === 'tencent:global');
    // 卡 id 的前缀是注册插件（腾讯包提供 UI），不是数据源；数据来自新浪。
    expect(card?.provider).toBe('tencent-finance');
    expect(card?.dataset).toEqual({ id: 'sina:global', scene: 'market:global' });
  });

  it('leaves only the static data-center card without a dataset', () => {
    expect(HOME_CARD_SEED.filter((one) => one.dataset === undefined).map((one) => one.id))
      .toEqual(['eastmoney:data-center']);
  });
});

describe('可用性', () => {
  it('marks a seed card without a registration as no-provider and keeps its expected provider', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    const view = registry.views('discover', seedRows(), []).find((one) => one.id === 'eastmoney:hot-stocks');
    expect(view).toMatchObject({
      available: false,
      reason: 'no-provider',
      provider: 'eastmoney',
      enabled: true,
      position: 1,
      span: 1,
    });
  });

  it('goes dataset-missing until the declared dataset is registered, then available', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    registry.register({
      id: 'eastmoney:hot-stocks',
      name: { zh: '热门股票', en: 'Hot stocks' },
      description: { zh: 'x', en: 'x' },
      dataset: { id: 'eastmoney:hot-stocks' },
    });
    const rows = seedRows();
    expect(registry.views('discover', rows, []).find((one) => one.id === 'eastmoney:hot-stocks'))
      .toMatchObject({ available: false, reason: 'dataset-missing' });
    expect(registry.views('discover', rows, [dataset('eastmoney:hot-stocks')]).find((one) => one.id === 'eastmoney:hot-stocks'))
      .toMatchObject({ available: true });
  });

  it('treats a registration without a dataset as available immediately', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    registry.register(registration('eastmoney:data-center'));
    const view = registry.views('discover', seedRows(), []).find((one) => one.id === 'eastmoney:data-center');
    expect(view).toMatchObject({ available: true });
    expect(view?.reason).toBeUndefined();
  });

  it('carries the registered dataset effective interval onto the view', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    registry.register(registration('eastmoney:calendar', { dataset: { id: 'eastmoney:calendar' } }));
    const view = registry
      .views('discover', seedRows(), [{ ...dataset('eastmoney:calendar'), minIntervalMs: 60_000 }])
      .find((one) => one.id === 'eastmoney:calendar');
    expect(view).toMatchObject({ available: true, minIntervalMs: 60_000 });

    // dataset 不在册时不带间隔:卡片不订阅,阈值也用不上。
    const missing = registry.views('discover', seedRows(), []).find((one) => one.id === 'eastmoney:calendar');
    expect(missing?.minIntervalMs).toBeUndefined();
    // 静态卡没有 dataset,同样没有间隔。
    const staticRegistry = createHomeCardRegistry({ warn: () => {} });
    staticRegistry.register(registration('eastmoney:data-center'));
    expect(staticRegistry.views('discover', seedRows(), []).find((one) => one.id === 'eastmoney:data-center')?.minIntervalMs)
      .toBeUndefined();
  });

  it('recomputes availability on every read instead of caching it', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    const rows = seedRows();
    registry.register({
      id: 'acme:ticker',
      name: text('ticker'),
      description: text('ticker'),
      dataset: { id: 'acme:ticker' },
    });
    const layout = [...rows, { id: 'acme:ticker', enabled: true, span: 1 as const }];
    expect(registry.views('discover', layout, []).find((one) => one.id === 'acme:ticker')?.reason).toBe('dataset-missing');
    expect(registry.views('discover', layout, [dataset('acme:ticker')]).find((one) => one.id === 'acme:ticker')?.available).toBe(true);
    expect(registry.views('discover', layout, []).find((one) => one.id === 'acme:ticker')?.reason).toBe('dataset-missing');
  });
});

describe('场景解析', () => {
  /** 一份场景投影。 */
  function scene(id: string, candidates: readonly string[], minIntervalMs = 30_000): SceneInfo {
    return { id, version: 1, title: text(id), candidates, minIntervalMs };
  }

  it('prefers a registered scene with candidates over the fallback dataset', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    registry.register(registration('tencent:global', {
      dataset: { id: 'sina:global', scene: 'market:global' },
    }));
    const view = registry
      .views('discover', seedRows(), [], [scene('market:global', ['sina:global'], 30_000)])
      .find((one) => one.id === 'tencent:global');
    expect(view).toMatchObject({
      available: true,
      resolved: { id: 'market:global', via: 'scene' },
      minIntervalMs: 30_000,
    });
  });

  it('falls back to the dataset when the scene has no candidates', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    registry.register(registration('tencent:global', {
      dataset: { id: 'sina:global', scene: 'market:global' },
    }));
    const view = registry
      .views('discover', seedRows(), [dataset('sina:global')], [scene('market:global', [])])
      .find((one) => one.id === 'tencent:global');
    expect(view).toMatchObject({
      available: true,
      resolved: { id: 'sina:global', via: 'dataset' },
      minIntervalMs: 5000,
    });
  });

  it('is unavailable when neither the scene nor the dataset is registered', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    registry.register(registration('tencent:global', {
      dataset: { id: 'sina:global', scene: 'market:global' },
    }));
    const view = registry.views('discover', seedRows(), [], []).find((one) => one.id === 'tencent:global');
    expect(view).toMatchObject({ available: false, reason: 'dataset-missing' });
    expect(view?.resolved).toBeUndefined();
  });

  it('uses sceneParams when the scene and dataset take different params', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    registry.register(registration('acme:valuation', {
      dataset: {
        id: 'acme:valuation-dataset',
        params: { limit: 1 },
        scene: 'acme:valuation',
        sceneParams: { market: 'cn', index: '000300' },
      },
    }));
    const view = registry
      .views('discover', [...seedRows(), { id: 'acme:valuation', enabled: true, span: 1 }], [], [scene('acme:valuation', ['acme:valuation-dataset'])])
      .find((one) => one.id === 'acme:valuation');
    expect(view?.resolved).toEqual({
      id: 'acme:valuation',
      params: { market: 'cn', index: '000300' },
      via: 'scene',
    });
  });

  it('inherits the seed scene on the same id and drops it when the id changes', () => {
    const seed = [{
      id: 'acme:card',
      name: text('acme'),
      description: text('acme'),
      defaultOrder: 1,
      defaultSpan: 1 as const,
      dataset: { id: 'acme:base', scene: 'market:global' },
      provider: 'acme',
    }];
    const rows = [{ id: 'acme:card', enabled: true, span: 1 as const }];
    const sceneList = [scene('market:global', ['acme:base'])];

    const inherited = createHomeCardRegistry({ seed, warn: () => {} });
    inherited.register(registration('acme:card', { dataset: { id: 'acme:base' } }));
    expect(inherited.views('discover', rows, [dataset('acme:base')], sceneList)
      .find((one) => one.id === 'acme:card')?.resolved)
      .toEqual({ id: 'market:global', via: 'scene' });

    const changed = createHomeCardRegistry({ seed, warn: () => {} });
    changed.register(registration('acme:card', { dataset: { id: 'acme:other' } }));
    expect(changed.views('discover', rows, [dataset('acme:other')], sceneList)
      .find((one) => one.id === 'acme:card')?.resolved)
      .toEqual({ id: 'acme:other', via: 'dataset' });
  });
});

describe('合并与顺序', () => {
  it('lets a registration override seed metadata and appends a new id at the end', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    registry.register({
      id: 'eastmoney:hot-stocks',
      name: { zh: '自有标题', en: 'Own title' },
      description: { zh: '自有描述', en: 'Own description' },
      defaultSpan: 1,
      target: { kind: 'instrument', instrumentId: '600519', template: 'stock' },
      dataset: { id: 'acme:other', params: { limit: 5 } },
    });
    registry.register(registration('acme:new-card'));

    expect(registry.defaults('discover').slice(0, 3)).toEqual([
      { id: 'eastmoney:today', enabled: true, span: 2 },
      { id: 'eastmoney:hot-stocks', enabled: true, span: 1 },
      { id: 'eastmoney:hot-sectors', enabled: true, span: 1 },
    ]);
    expect(registry.defaults('discover').at(-1)).toEqual({ id: 'acme:new-card', enabled: true, span: 1 });

    const view = registry
      .views('discover', [...seedRows(), { id: 'acme:new-card', enabled: true, span: 2 }], [])
      .find((one) => one.id === 'eastmoney:hot-stocks');
    expect(view).toMatchObject({
      name: { zh: '自有标题', en: 'Own title' },
      description: { zh: '自有描述', en: 'Own description' },
      provider: 'eastmoney',
      dataset: { id: 'acme:other', params: { limit: 5 } },
      target: { kind: 'instrument', instrumentId: '600519', template: 'stock' },
    });
  });

  it('inherits seed params only while the dataset id stays the same', () => {
    const different = createHomeCardRegistry({ warn: () => {} });
    different.register(registration('eastmoney:hot-stocks', { dataset: { id: 'acme:other' } }));
    // 换数据源后参数不再是同一份契约,不能跟着继承。
    expect(different.views('discover', seedRows(), []).find((one) => one.id === 'eastmoney:hot-stocks')?.dataset)
      .toEqual({ id: 'acme:other' });

    const same = createHomeCardRegistry({ warn: () => {} });
    same.register(registration('eastmoney:hot-stocks', { dataset: { id: 'eastmoney:hot-stocks' } }));
    expect(same.views('discover', seedRows(), []).find((one) => one.id === 'eastmoney:hot-stocks')?.dataset)
      .toEqual({ id: 'eastmoney:hot-stocks', params: { limit: 20 } });
  });

  it('returns views in layout order and takes enabled/span from the layout row', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    const views = registry.views('discover', [
      { id: 'eastmoney:limit-up', enabled: false, span: 2 },
      { id: 'unknown:card', enabled: true, span: 1 },
      { id: 'eastmoney:hot-stocks', enabled: true, span: 1 },
      { id: 'eastmoney:hot-sectors', enabled: true, span: 1 },
    ], []);

    expect(views.map((one) => one.id)).toEqual([
      'eastmoney:limit-up',
      'eastmoney:hot-stocks',
      'eastmoney:hot-sectors',
    ]);
    expect(views.map((one) => one.position)).toEqual([0, 2, 3]);
    expect(views.map((one) => one.span)).toEqual([2, 1, 1]);
    expect(views[0]).toMatchObject({ enabled: false, reason: 'no-provider' });
  });
});

describe('注册纪律', () => {
  it('rejects a duplicate id', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    registry.register(registration('acme:card'));
    expect(() => registry.register(registration('acme:card'))).toThrow(/acme:card/);
  });

  it('only removes the registration its disposer owns', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    const layout = [{ id: 'acme:card', enabled: true, span: 1 as const }];

    const first = registry.register(registration('acme:card'));
    first();
    registry.register(registration('acme:card', { name: { zh: '第二版', en: 'second' } }));
    first();
    expect(registry.views('discover', layout, []).find((one) => one.id === 'acme:card')?.name.zh).toBe('第二版');
  });

  it('isolates a throwing subscriber so the registration still lands', () => {
    const warn = vi.fn();
    const registry = createHomeCardRegistry({ warn });
    const healthy = vi.fn();
    registry.subscribe(() => {
      throw new Error('boom');
    });
    registry.subscribe(healthy);

    expect(() => registry.register(registration('acme:card'))).not.toThrow();
    expect(healthy).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();
  });

  it('notifies on register and dispose, and drops subscriptions on dispose', () => {
    const registry = createHomeCardRegistry({ warn: () => {} });
    const listener = vi.fn();
    registry.subscribe(listener);
    const disposeCard = registry.register(registration('acme:card'));
    expect(listener).toHaveBeenCalledTimes(1);

    registry.dispose();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(registry.views('discover', [{ id: 'acme:card', enabled: true, span: 1 }], [])).toEqual([]);
    expect(() => registry.register(registration('acme:other'))).toThrow();

    disposeCard();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
