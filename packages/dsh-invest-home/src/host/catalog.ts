/**
 * 宿主侧的卡片注册表:把**期望目录**(seed)与插件注册合并成 joined 视图,并在每次读取
 * 时按当前 dataset 注册表现算可用性。
 *
 * 三条纪律与核心的 `createRegistry` 同源,但这里不接受「用注册删掉 seed」:
 *
 * 1. seed 是默认布局与占位的种子,注册只**覆盖元数据**并让 `available` 变真;
 * 2. 同 id 重复注册抛错,不做静默覆盖;
 * 3. disposer 只在「现在挂着的还是我这一项」时才删 —— 否则 A 的清理会删掉 B 后来
 *    注册的同 id 卡片(HMR / 重装时序里必现)。
 *
 * `available` 不缓存:插件卸载后下一次 `views()` 就该回到占位,不需要谁去失效。
 *
 * @module dsh-invest-home/host/catalog
 */

import type { DatasetInfo, SceneInfo } from 'dsh-invest';
import type {
  HomeCardDatasetRef,
  HomeCardRegistration,
  HomeCardResolved,
  HomeCardSeed,
  HomeCardView,
  LayoutRow,
} from '../shared/cards.ts';
import type { HomeBoard } from '../shared/boards.ts';
import { DEFAULT_HOME_BOARD } from '../shared/boards.ts';
import { HOME_CARD_SEED } from '../shared/catalog.ts';

/** 造注册表的选项。 */
export interface CreateHomeCardRegistryOptions {
  /** 期望目录;缺省 {@link HOME_CARD_SEED}。测试与将来的多套目录可覆盖。 */
  readonly seed?: readonly HomeCardSeed[];
  /** 订阅者抛错的诊断出口;缺省静默(不写 `console`)。 */
  readonly warn?: (message: string) => void;
}

/** 宿主卡片注册表。`views()` 与 `defaults()` 都是纯查询,不改变状态。 */
export interface HomeCardRegistry {
  /**
   * 注册一张卡的宿主元数据。
   * @param card - 卡片元数据。
   * @returns 撤销函数;**幂等**,且只在「现在挂着的还是这一项」时才删。
   */
  register(card: HomeCardRegistration): () => void;
  /**
   * 把某个面的布局行拼成 joined 视图,顺序与布局行一致。
   *
   * 目录里没有的布局 id(插件已卸载)跳过,但仍占一个 `position` 下标;
   * 不在布局里的卡片不出现 —— 补默认行是布局读路径的职责,不是这里的。
   * @param board - 哪一个面。
   * @param layout - 当前布局行。
   * @param datasets - 核心此刻已注册的 dataset 投影。
   * @param scenes - 核心此刻已注册的场景投影；缺省按没有场景处理。
   * @returns 按布局顺序排列的视图。
   */
  views(
    board: HomeBoard,
    layout: readonly LayoutRow[],
    datasets: readonly DatasetInfo[],
    scenes?: readonly SceneInfo[],
  ): readonly HomeCardView[];
  /** 某个面的默认布局行:seed 顺序 + 新注册 id(注册顺序追加)。 */
  defaults(board: HomeBoard): readonly LayoutRow[];
  /** 订阅注册表变化;参数是变动的那一面(释放时 `undefined` = 全部)。 */
  subscribe(listener: (board?: HomeBoard) => void): () => void;
  /** 释放全部注册与订阅;之后不再接受注册。可重复调用。 */
  dispose(): void;
}

/** 一张 seed/注册属于哪个面(缺省发现页)。 */
function boardOf(card: { readonly board?: HomeBoard }): HomeBoard {
  return card.board ?? DEFAULT_HOME_BOARD;
}

/** 把 seed 与注册合并成一份元数据;注册的已声明字段覆盖 seed。 */
function merge(
  seed: HomeCardSeed | undefined,
  registration: HomeCardRegistration | undefined,
): HomeCardRegistration {
  if (seed === undefined) {
    // views()/defaults() 只在至少有一侧时调用它。
    return registration as HomeCardRegistration;
  }
  const base: HomeCardRegistration = {
    id: seed.id,
    board: boardOf(seed),
    name: seed.name,
    description: seed.description,
    defaultOrder: seed.defaultOrder,
    defaultSpan: seed.defaultSpan,
    ...(seed.source === undefined ? {} : { source: seed.source }),
    ...(seed.dataset === undefined ? {} : { dataset: seed.dataset }),
  };
  if (registration === undefined) return base;

  /*
   * dataset 按字段合并而不是整体替换:东财这类插件注册时通常只写 `{ id }`,默认参数
   * 仍该来自 seed。两边 id 不同就说明注册换了数据源,此时 seed 的 params 不再适用。
   */
  const dataset = mergeDataset(seed.dataset, registration.dataset);
  return {
    ...base,
    ...registration,
    ...(registration.defaultOrder === undefined ? { defaultOrder: base.defaultOrder } : {}),
    ...(registration.defaultSpan === undefined ? { defaultSpan: base.defaultSpan } : {}),
    ...(dataset === undefined ? {} : { dataset }),
  };
}

/** 合并 dataset 引用;同 id 时未声明的字段回落到 seed。 */
function mergeDataset(
  seeded: HomeCardDatasetRef | undefined,
  registered: HomeCardDatasetRef | undefined,
): HomeCardDatasetRef | undefined {
  if (registered === undefined) return seeded;
  const sameId = seeded !== undefined && seeded.id === registered.id;
  const params = registered.params ?? (sameId ? seeded?.params : undefined);
  const scene = registered.scene ?? (sameId ? seeded?.scene : undefined);
  const sceneParams = registered.sceneParams ?? (sameId ? seeded?.sceneParams : undefined);
  return {
    id: registered.id,
    ...(params === undefined ? {} : { params }),
    ...(scene === undefined ? {} : { scene }),
    ...(sceneParams === undefined ? {} : { sceneParams }),
  };
}

/** 把异常折成一句可读文本(不 value-import 核心的 describeError)。 */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 造一个宿主卡片注册表。
 * @param options - 期望目录与诊断出口。
 * @returns 注册表。
 */
export function createHomeCardRegistry(options: CreateHomeCardRegistryOptions = {}): HomeCardRegistry {
  const seed = options.seed ?? HOME_CARD_SEED;
  const warn = options.warn ?? (() => {});
  const seedById = new Map(seed.map((one) => [one.id, one]));
  /** 插入顺序 = 新卡片追加顺序。 */
  const registrations = new Map<string, HomeCardRegistration>();
  const listeners = new Set<(board?: HomeBoard) => void>();
  let disposed = false;

  const notify = (board?: HomeBoard): void => {
    // 先复制:listener 在通知里退订自己(极常见)不该让迭代跳过别人。
    for (const listener of [...listeners]) {
      try {
        listener(board);
      } catch (error) {
        warn(`home cards: 订阅者抛错,已隔离(${describeError(error)})`);
      }
    }
  };

  return {
    register(card) {
      if (disposed) throw new Error('home cards: 注册表已释放');
      if (registrations.has(card.id)) {
        throw new Error(`home cards: id '${card.id}' 已经注册过了`);
      }
      registrations.set(card.id, card);
      notify(boardOf(card));
      return () => {
        if (registrations.get(card.id) !== card) return;
        registrations.delete(card.id);
        notify(boardOf(card));
      };
    },

    views(board, layout, datasets, scenes = []) {
      const datasetIds = new Set(datasets.map((one) => one.id));
      const intervalById = new Map(datasets.map((one) => [one.id, one.minIntervalMs]));
      const sceneById = new Map(scenes.map((one) => [one.id, one]));
      const views: HomeCardView[] = [];
      layout.forEach((row, position) => {
        const seeded = seedById.get(row.id);
        const registration = registrations.get(row.id);
        const source = seeded ?? registration;
        if (source === undefined) return;
        // 行 id 来自某个面的布局;另一个面的行不该在这里出现(防御,不是主判据)。
        if (boardOf(source) !== board) return;
        const merged = merge(seeded, registration);
        const wanted = merged.dataset;
        let resolved: HomeCardResolved | undefined;
        if (wanted !== undefined) {
          const sceneDef = wanted.scene === undefined ? undefined : sceneById.get(wanted.scene);
          const sceneParams = wanted.sceneParams ?? wanted.params;
          if (sceneDef !== undefined && sceneDef.candidates.length > 0) {
            resolved = {
              id: sceneDef.id,
              ...(sceneParams === undefined ? {} : { params: sceneParams }),
              via: 'scene',
            };
          } else if (datasetIds.has(wanted.id)) {
            resolved = {
              id: wanted.id,
              ...(wanted.params === undefined ? {} : { params: wanted.params }),
              via: 'dataset',
            };
          }
        }
        const scene = wanted?.scene === undefined ? undefined : sceneById.get(wanted.scene);
        const available = registration !== undefined
          && (wanted === undefined || resolved !== undefined);
        const reason = available
          ? undefined
          : registration === undefined
            ? 'no-provider' as const
            : 'dataset-missing' as const;
        // 有效间隔按解析后的身份算；场景值来自 SceneInfo，避免首页重算地板。
        const minIntervalMs = resolved === undefined
          ? undefined
          : resolved.via === 'scene'
            ? scene?.minIntervalMs
            : intervalById.get(resolved.id);
        views.push({
          ...merged,
          available,
          ...(reason === undefined ? {} : { reason }),
          ...(seeded === undefined ? {} : { provider: seeded.provider }),
          ...(resolved === undefined ? {} : { resolved }),
          ...(minIntervalMs === undefined ? {} : { minIntervalMs }),
          enabled: row.enabled,
          position,
          span: row.span,
        });
      });
      return views;
    },

    defaults(board) {
      const rows: LayoutRow[] = [];
      for (const seeded of seed) {
        if (boardOf(seeded) !== board) continue;
        const merged = merge(seeded, registrations.get(seeded.id));
        rows.push({ id: seeded.id, enabled: true, span: merged.defaultSpan ?? seeded.defaultSpan });
      }
      for (const registration of registrations.values()) {
        if (boardOf(registration) !== board) continue;
        if (seedById.has(registration.id)) continue;
        rows.push({ id: registration.id, enabled: true, span: registration.defaultSpan ?? 1 });
      }
      return rows;
    },

    subscribe(listener) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      registrations.clear();
      // 先通知「目录变了」再摘掉订阅者:释放期间还挂着的 listener 仍收到最后一次机会。
      notify();
      listeners.clear();
    },
  };
}
