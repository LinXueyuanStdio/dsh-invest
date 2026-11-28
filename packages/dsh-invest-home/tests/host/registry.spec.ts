/**
 * 卡片服务的判据:读路径补齐目录里缺的行、写路径只收完整排列、CAS 冲突原样传播、
 * 订阅逐 listener 隔离。
 *
 * 这些用例钉的是**服务层独有的语义**,不是 DB/注册表已经钉过的那些:补行让「新注册的卡
 * 不用重置就出现」;完整排列让「拖一下就丢了一张卡」不可能发生;stale 原样传播让 409
 * 的判据留在 DB 一处。`code: 'bad-args'` 一律在写库之前抛出 —— 一次非法写不该留下
 * revision 痕迹,否则别的页面会被迫重读一份没变的布局。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { DatasetInfo, LocalizedText, SceneInfo } from 'dsh-invest';
import type { HomeCardRegistration, HomeCardSeed, LayoutRow } from '../../src/shared/cards.ts';
import { createHomeCardRegistry, type HomeCardRegistry } from '../../src/host/catalog.ts';
import {
  createLayoutDb,
  StaleLayoutRevisionError,
  type LayoutDb,
  type LayoutDbSnapshot,
} from '../../src/host/layout-db.ts';
import { createHomeCardsService, type HomeLayoutPatch } from '../../src/host/registry.ts';

/** 两种语言同文的测试文案。 */
function text(value: string): LocalizedText {
  return { zh: value, en: value };
}

const SEED: readonly HomeCardSeed[] = [
  {
    id: 'a',
    name: text('a'),
    description: text('a'),
    defaultOrder: 1,
    defaultSpan: 2,
    provider: 'acme',
  },
  {
    id: 'b',
    name: text('b'),
    description: text('b'),
    defaultOrder: 2,
    defaultSpan: 1,
    provider: 'acme',
    dataset: { id: 'acme:b' },
  },
];

function registration(id: string, overrides: Partial<HomeCardRegistration> = {}) {
  return { id, name: text(id), description: text(id), ...overrides };
}

/** 一份已注册的 dataset 信息。 */
function dataset(id: string): DatasetInfo {
  return { id, title: text(id), control: false, minIntervalMs: 5000, current: 1, versions: [1], schemas: 'opaque', hasSubscribe: false };
}

/** 一个可控的假 DB:内存行 + 同一条 CAS 判据,不碰文件。 */
interface FakeDb {
  readonly db: LayoutDb;
  rows(): readonly LayoutRow[];
  revision(): number;
  writes(): number;
}

function fakeDb(options: {
  readonly cards?: readonly LayoutRow[];
  readonly revision?: number;
  readonly persisted?: boolean;
  readonly status?: 'ready' | 'unavailable';
  readonly detail?: string;
  readonly defaults?: (board: 'discover' | 'hotboard') => readonly LayoutRow[];
} = {}): FakeDb {
  let state: LayoutDbSnapshot = {
    revision: options.revision ?? 0,
    persisted: options.persisted ?? false,
    status: options.status ?? 'ready',
    cards: [...(options.cards ?? [])],
    ...(options.detail === undefined ? {} : { detail: options.detail }),
  };
  let writeCount = 0;
  const listeners = new Set<(board: 'discover' | 'hotboard') => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) listener('discover');
  };
  const snapshot = (): LayoutDbSnapshot => ({ ...state, cards: [...state.cards] });

  const db: LayoutDb = {
    async read() {
      return snapshot();
    },
    async write(input) {
      if (input.baseRevision !== undefined && input.baseRevision !== state.revision) {
        throw new StaleLayoutRevisionError(state.revision);
      }
      state = {
        revision: state.revision + 1,
        persisted: true,
        status: 'ready',
        cards: input.cards.map((row) => ({ ...row })),
      };
      writeCount += 1;
      notify();
      return snapshot();
    },
    async reset(baseRevision) {
      if (baseRevision !== undefined && baseRevision !== state.revision) {
        throw new StaleLayoutRevisionError(state.revision);
      }
      state = {
        revision: state.revision + 1,
        persisted: true,
        status: 'ready',
        cards: (options.defaults?.('discover') ?? []).map((row) => ({ ...row })),
      };
      writeCount += 1;
      notify();
      return snapshot();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      listeners.clear();
    },
  };

  return { db, rows: () => [...state.cards], revision: () => state.revision, writes: () => writeCount };
}

/** 真注册表 + 假 DB 的服务;`defaults` 接注册表的默认行,与宿主接线同构。 */
function makeService(options: {
  readonly cards?: readonly LayoutRow[];
  readonly revision?: number;
  readonly persisted?: boolean;
  readonly status?: 'ready' | 'unavailable';
  readonly detail?: string;
  readonly datasets?: readonly DatasetInfo[];
  readonly scenes?: readonly SceneInfo[];
  readonly warn?: (message: string) => void;
} = {}): { service: ReturnType<typeof createHomeCardsService>; registry: HomeCardRegistry; fake: FakeDb } {
  const registry = createHomeCardRegistry({ seed: SEED, warn: () => {} });
  const fake = fakeDb({
    ...(options.cards === undefined ? {} : { cards: options.cards }),
    ...(options.revision === undefined ? {} : { revision: options.revision }),
    ...(options.persisted === undefined ? {} : { persisted: options.persisted }),
    ...(options.status === undefined ? {} : { status: options.status }),
    ...(options.detail === undefined ? {} : { detail: options.detail }),
    defaults: (board: 'discover' | 'hotboard') => registry.defaults(board),
  });
  const service = createHomeCardsService({
    db: fake.db,
    registry,
    datasets: () => options.datasets ?? [],
    scenes: () => options.scenes ?? [],
    ...(options.warn === undefined ? {} : { warn: options.warn }),
  });
  return { service, registry, fake };
}

describe('读路径', () => {
  it('passes scenes into the catalog projection', async () => {
    const scenes: readonly SceneInfo[] = [{
      id: 'market:global',
      version: 1,
      title: text('global'),
      candidates: ['sina:global'],
      minIntervalMs: 30_000,
    }];
    const { service, registry } = makeService({
      datasets: [dataset('sina:global')],
      scenes,
    });
    registry.register({
      ...registration('b'),
      dataset: { id: 'sina:global', scene: 'market:global' },
    });
    const snapshot = await service.readLayout();
    expect(snapshot.catalog.find((one) => one.id === 'b')).toMatchObject({
      available: true,
      resolved: { id: 'market:global', via: 'scene' },
      minIntervalMs: 30_000,
    });
  });

  it('returns rows plus joined catalog views from the db snapshot', async () => {
    const { service, registry } = makeService({ datasets: [dataset('acme:b')] });
    registry.register(registration('a'));
    registry.register({ ...registration('b'), dataset: { id: 'acme:b' } });

    const snapshot = await service.readLayout();
    expect(snapshot).toMatchObject({ revision: 0, persisted: false, status: 'ready' });
    expect(snapshot.cards).toEqual([
      { id: 'a', enabled: true, span: 2 },
      { id: 'b', enabled: true, span: 1 },
    ]);
    expect(snapshot.catalog.map((one) => one.id)).toEqual(['a', 'b']);
    expect(snapshot.catalog[1]).toMatchObject({ available: true, enabled: true, position: 1, span: 1 });
  });

  it('appends stored-missing rows and a registration that arrives without a reset', async () => {
    const { service, registry, fake } = makeService({
      cards: [{ id: 'a', enabled: false, span: 1 }],
      persisted: true,
      revision: 4,
    });

    const first = await service.readLayout();
    expect(first.cards).toEqual([
      { id: 'a', enabled: false, span: 1 },
      { id: 'b', enabled: true, span: 1 },
    ]);

    registry.register(registration('c', { defaultSpan: 2 }));
    const second = await service.readLayout();
    expect(second.cards.at(-1)).toEqual({ id: 'c', enabled: true, span: 2 });
    expect(second.catalog.map((one) => one.id)).toEqual(['a', 'b', 'c']);
    // 读取不写库:补行是投影,不是一次隐式保存。
    expect(fake.revision()).toBe(4);
    expect(fake.writes()).toBe(0);
  });

  it('keeps stored ids of uninstalled cards in place while skipping them in the catalog', async () => {
    const { service } = makeService({
      cards: [
        { id: 'a', enabled: true, span: 2 },
        { id: 'gone:card', enabled: true, span: 1 },
      ],
    });

    const snapshot = await service.readLayout();
    expect(snapshot.cards.map((one) => one.id)).toEqual(['a', 'gone:card', 'b']);
    expect(snapshot.catalog.map((one) => one.id)).toEqual(['a', 'b']);
  });

  it('passes an unavailable db status and its reason through with the default rows', async () => {
    const { service } = makeService({ status: 'unavailable', detail: 'file is not a database' });
    const snapshot = await service.readLayout();
    expect(snapshot.status).toBe('unavailable');
    // 原因要上来:健康面(Spec §8.9)靠它说「坏在哪」,不能只剩一个 unavailable。
    expect(snapshot.detail).toBe('file is not a database');
    expect(snapshot.cards.map((one) => one.id)).toEqual(['a', 'b']);
  });
});

describe('写路径', () => {
  it('writes a full order and exposes catalog views', async () => {
    const { service, fake } = makeService();
    const snapshot = await service.setLayout({ baseRevision: 0, order: ['a', 'b'], cards: { a: { enabled: false } } });

    expect(snapshot.cards).toEqual([
      { id: 'a', enabled: false, span: 2 },
      { id: 'b', enabled: true, span: 1 },
    ]);
    expect(snapshot.catalog.map((one) => one.id)).toEqual(['a', 'b']);
    expect(snapshot.catalog[0]).toMatchObject({ enabled: false, position: 0, span: 2 });
    expect(snapshot).toMatchObject({ revision: 1, persisted: true, status: 'ready' });
    expect(fake.rows()).toEqual(snapshot.cards);
  });

  it('reorders, keeps unmentioned rows and merges patches over them', async () => {
    const { service } = makeService({
      cards: [
        { id: 'b', enabled: true, span: 2 },
        { id: 'a', enabled: true, span: 1 },
      ],
    });

    const snapshot = await service.setLayout({ order: ['a', 'b'], cards: { b: { enabled: false } } });
    expect(snapshot.cards).toEqual([
      { id: 'a', enabled: true, span: 1 },
      { id: 'b', enabled: false, span: 2 },
    ]);
  });

  it('honors a residual id that the client does mention in the order', async () => {
    const { service } = makeService({
      cards: [
        { id: 'a', enabled: true, span: 2 },
        { id: 'gone:card', enabled: false, span: 1 },
        { id: 'b', enabled: true, span: 1 },
      ],
    });

    const snapshot = await service.setLayout({ order: ['gone:card', 'b', 'a'] });
    expect(snapshot.cards.map((one) => one.id)).toEqual(['gone:card', 'b', 'a']);
    expect(snapshot.catalog.map((one) => one.id)).toEqual(['b', 'a']);
  });

  it('does not require residual ids in order and appends them instead of dropping', async () => {
    const { service } = makeService({
      cards: [
        { id: 'a', enabled: true, span: 2 },
        { id: 'ghost', enabled: false, span: 1 },
        { id: 'b', enabled: true, span: 1 },
      ],
    });

    // 界面只拿得到 catalog(这里就是 a/b),所以这就是它唯一能构造出来的 order。
    const snapshot = await service.setLayout({ order: ['a', 'b'] });
    expect(snapshot.cards).toEqual([
      { id: 'a', enabled: true, span: 2 },
      { id: 'b', enabled: true, span: 1 },
      { id: 'ghost', enabled: false, span: 1 },
    ]);
    expect(snapshot.catalog.map((one) => one.id)).toEqual(['a', 'b']);
  });

  it('rejects an order that omits a catalog card even when it lists a residual one', async () => {
    const { service, fake } = makeService({
      cards: [
        { id: 'a', enabled: true, span: 2 },
        { id: 'ghost', enabled: true, span: 1 },
        { id: 'b', enabled: true, span: 1 },
      ],
    });

    await expect(service.setLayout({ order: ['a', 'ghost'] })).rejects.toMatchObject({ code: 'bad-args' });
    expect(fake.writes()).toBe(0);
  });

  it('rejects a cards patch on a residual id even though the row is preserved', async () => {
    const { service, fake } = makeService({
      cards: [
        { id: 'a', enabled: true, span: 2 },
        { id: 'ghost', enabled: false, span: 1 },
        { id: 'b', enabled: true, span: 1 },
      ],
    });

    await expect(service.setLayout({ cards: { ghost: { enabled: true } } })).rejects.toMatchObject({ code: 'bad-args' });
    expect(fake.writes()).toBe(0);
  });

  it('rejects an order that is not a full permutation', async () => {
    const { service } = makeService();
    await expect(service.setLayout({ order: ['a'] })).rejects.toMatchObject({ code: 'bad-args' });
  });

  it('rejects unknown ids, duplicates and non-string order entries', async () => {
    for (const order of [
      ['a', 'b', 'zzz'],
      ['a', 'a'],
      ['a', 'b', 3 as unknown as string],
      'a,b' as unknown as readonly string[],
    ]) {
      const { service, fake } = makeService();
      await expect(service.setLayout({ order })).rejects.toMatchObject({ code: 'bad-args' });
      expect(fake.writes()).toBe(0);
    }
  });

  it('rejects unknown card patches and bad enabled/span/baseRevision values before writing', async () => {
    for (const patch of [
      { cards: { zzz: {} } },
      { cards: { a: { span: 3 as unknown as 1 } } },
      { cards: { a: { enabled: 'no' as unknown as boolean } } },
      { cards: { a: 'x' as unknown as { enabled?: boolean } } },
      { cards: ['a'] as unknown as Record<string, { enabled?: boolean }> },
      { baseRevision: -1 },
      { baseRevision: 1.5 },
    ]) {
      const { service, fake } = makeService();
      await expect(service.setLayout(patch as never)).rejects.toMatchObject({ code: 'bad-args' });
      expect(fake.writes()).toBe(0);
    }
  });

  it('a set with nothing to change returns the current snapshot without writing', async () => {
    const { service, fake } = makeService({
      cards: [
        { id: 'a', enabled: true, span: 2 },
        { id: 'b', enabled: true, span: 1 },
      ],
      revision: 4,
      persisted: true,
    });

    const patches: readonly HomeLayoutPatch[] = [
      {},
      { baseRevision: 4 },
      { cards: {} },
      { cards: { a: {} } },
      // 与当前值相同的补丁也是空写:显式写同一行不该产生新 revision。
      { cards: { a: { enabled: true, span: 2 } } },
    ];
    for (const patch of patches) {
      const snapshot = await service.setLayout(patch);
      expect(snapshot.revision, JSON.stringify(patch)).toBe(4);
      expect(snapshot.persisted).toBe(true);
      expect(snapshot.status).toBe('ready');
      expect(fake.writes(), JSON.stringify(patch)).toBe(0);
      expect(fake.revision()).toBe(4);
    }
  });

  it('a no-op set still honors baseRevision: a stale base is stale, never a silent success', async () => {
    const { service, fake } = makeService({
      cards: [
        { id: 'a', enabled: true, span: 2 },
        { id: 'b', enabled: true, span: 1 },
      ],
      revision: 4,
      persisted: true,
    });

    await expect(service.setLayout({ baseRevision: 3, cards: {} }))
      .rejects.toMatchObject({ code: 'stale-revision', revision: 4 });
    expect(fake.writes()).toBe(0);
    expect(fake.revision()).toBe(4);
  });

  it('an explicit order is a write even when it matches the current order', async () => {
    const { service, fake } = makeService({
      cards: [
        { id: 'a', enabled: true, span: 2 },
        { id: 'b', enabled: true, span: 1 },
      ],
      persisted: true,
    });

    const snapshot = await service.setLayout({ order: ['a', 'b'] });
    expect(snapshot).toMatchObject({ revision: 1, persisted: true });
    expect(fake.writes()).toBe(1);
  });

  it('propagates stale-revision from the db instead of merging', async () => {
    const { service, fake } = makeService();
    await expect(service.setLayout({ baseRevision: 5, order: ['a', 'b'] }))
      .rejects.toMatchObject({ code: 'stale-revision', revision: 0 });
    expect(fake.writes()).toBe(0);
    expect(fake.revision()).toBe(0);
  });

  it('resets to the registry defaults including a registration that arrived later', async () => {
    const { service, registry, fake } = makeService({
      cards: [{ id: 'b', enabled: false, span: 2 }],
    });
    registry.register(registration('c'));

    const snapshot = await service.resetLayout(0);
    expect(snapshot.cards).toEqual([
      { id: 'a', enabled: true, span: 2 },
      { id: 'b', enabled: true, span: 1 },
      { id: 'c', enabled: true, span: 1 },
    ]);
    expect(snapshot).toMatchObject({ revision: 1, persisted: true, status: 'ready' });
    expect(fake.rows()).toEqual(snapshot.cards);
  });

  it('propagates stale-revision on reset too', async () => {
    const { service, fake } = makeService();
    await expect(service.resetLayout(3)).rejects.toMatchObject({ code: 'stale-revision', revision: 0 });
    expect(fake.writes()).toBe(0);
  });
});

describe('订阅', () => {
  it('notifies layout listeners on write and on registration, isolating a throwing listener', async () => {
    const warn = vi.fn();
    const { service, registry } = makeService({ warn });
    const healthy = vi.fn();
    const off = service.subscribeLayout(() => {
      throw new Error('boom');
    });
    service.subscribeLayout(healthy);

    await service.setLayout({ order: ['a', 'b'] });
    expect(healthy).toHaveBeenCalledTimes(1);

    registry.register(registration('c'));
    expect(healthy).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalled();

    off();
    await service.setLayout({ order: ['a', 'b', 'c'] });
    expect(healthy).toHaveBeenCalledTimes(3);
  });

  it('notifies catalog listeners on registration but not on a layout write', async () => {
    const warn = vi.fn();
    const { service, registry } = makeService({ warn });
    const healthy = vi.fn();
    service.subscribe(() => {
      throw new Error('boom');
    });
    const off = service.subscribe(healthy);

    registry.register(registration('c'));
    expect(healthy).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();

    await service.setLayout({ order: ['a', 'b', 'c'] });
    expect(healthy).toHaveBeenCalledTimes(1);

    off();
    registry.register(registration('d'));
    expect(healthy).toHaveBeenCalledTimes(1);
  });

  it('exposes the probe features of the service (Spec §6.2)', () => {
    const { service } = makeService();
    expect(service.features).toEqual(['cards', 'layout', 'actions', 'catalog', 'hotboard']);
  });
});

describe('卡片投影', () => {
  it('lists cards in default order and picks up a registration without a db read', () => {
    const { service, registry } = makeService();
    expect(service.cards().map((one) => one.id)).toEqual(['a', 'b']);

    registry.register(registration('c', { defaultSpan: 2 }));
    expect(service.cards().map((one) => one.id)).toEqual(['a', 'b', 'c']);
    expect(service.cards().at(-1)).toMatchObject({ span: 2, position: 2 });
  });

  it('forwards registration to the underlying registry', () => {
    const { service } = makeService();
    const off = service.register(registration('c'));
    expect(service.cards().map((one) => one.id)).toEqual(['a', 'b', 'c']);
    expect(() => service.register(registration('c'))).toThrow();
    off();
    expect(service.cards().map((one) => one.id)).toEqual(['a', 'b']);
  });
});

describe('与真实 DB 接线', () => {
  it('persists a write, reads it back and rejects a stale base from another page', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-home-cards-'));
    const registry = createHomeCardRegistry({ seed: SEED, warn: () => {} });
    const db = createLayoutDb({
      file: join(dir, 'home', 'home.sqlite'),
      defaultCards: (board) => registry.defaults(board),
      warn: () => {},
    });
    try {
      const service = createHomeCardsService({ db, registry, datasets: () => [] });

      const first = await service.setLayout({ baseRevision: 0, order: ['b', 'a'] });
      expect(first).toMatchObject({ revision: 1, persisted: true, status: 'ready' });
      expect((await service.readLayout()).cards).toEqual(first.cards);

      // 另一个页面还拿着 revision 0:它的提交必须被拒,且库里的行一个都不变。
      await expect(service.setLayout({ baseRevision: 0, order: ['a', 'b'] }))
        .rejects.toMatchObject({ code: 'stale-revision' });
      expect((await service.readLayout()).cards).toEqual(first.cards);
    } finally {
      db.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
