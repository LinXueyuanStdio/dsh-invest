/**
 * 卡片服务:宿主侧读/写布局的**唯一**入口。
 *
 * 它把三份东西拼成一条判据:布局行(DB,有序)、卡片目录(注册表,带可用性)、以及
 * 两者 join 出来的视图。上层(动作、HTTP 路由、控制 dataset)只认这一层,不再各自
 * 去读 DB 或调注册表 —— 否则「补上缺行」「写前校验」「通知订阅者」三件事会各写一遍,
 * 而它们漏一处的表现都很隐蔽(新注册的卡不出现 / 拖一下丢一张卡 / 别的页面不刷新)。
 *
 * 三条语义由这里守:
 *
 * 1. **读是投影,不是隐式保存。** `readLayout` 把目录里缺的行(新注册的卡、从没落库过
 *    的 seed)补在末尾,但不写库;所以升级插件后不需要用户点一次「重置」才看得到新卡。
 * 2. **写只收目录的完整排列。** `order` 必须把**目录/默认行**(seed + 注册,含禁用的)
 *    各列一次;少一个、重复一个、未知 id 都是 {@link BadLayoutArgsError} —— 合并式写入
 *    会把「客户端只见过一半卡片」变成删卡。库里残留的已卸载插件行**不要求**出现在
 *    `order` 里(界面只拿得到 catalog),没提到的按原相对顺序补在末尾,永远不丢;
 *    `cards` 的键只认目录 id,给残留行打补丁是 `bad-args`。
 * 3. **冲突归 DB。** `baseRevision` 过期一律让 DB 的 `stale-revision` 原样上来,服务
 *    不重试、不合并不覆盖:那是「别的页面刚保存过」的唯一信号。
 * 4. **空写不涨 revision。** 没给 `order` 且补丁一行都没改到(`{}`、`cards: {}`、只带
 *    `baseRevision`)时返回当前快照;冲突检查照做,过期仍是 `stale-revision`。
 *
 * @module dsh-invest-home/host/registry
 */

import type { DatasetInfo, SceneInfo } from 'dsh-invest';
import type { HomeBoard } from '../shared/boards.ts';
import { DEFAULT_HOME_BOARD, homeBoardOf } from '../shared/boards.ts';
import type { HomeCardRegistration, HomeCardView, LayoutRow } from '../shared/cards.ts';
import type { HomeCardRegistry } from './catalog.ts';
import { StaleLayoutRevisionError, type LayoutDb, type LayoutDbSnapshot } from './layout-db.ts';

/** 一次布局读/写的结果:行是权威顺序,视图是 join 出来的渲染数据。 */
export interface HomeLayoutSnapshot {
  /** 这是哪一个面的布局(发现页 / 热榜);缺省发现页。 */
  readonly board?: HomeBoard;
  readonly revision: number;
  /** DB 里真有那一行时为真;`false` 表示这是补出来的默认视图,还没保存过。 */
  readonly persisted: boolean;
  readonly status: 'ready' | 'unavailable';
  /** 完整、有序的行列表(含已卸载插件残留的 id)。 */
  readonly cards: readonly LayoutRow[];
  /** 与 `cards` 顺序一致的视图;目录里没有的 id 跳过但占位。 */
  readonly catalog: readonly HomeCardView[];
  /** 不可用的原因(只在 `status: 'unavailable'` 时出现;诊断用,不进界面文案)。 */
  readonly detail?: string;
}

/** 一次布局修改。三项都可省略:没有 `order` 就保留当前顺序,没有 `cards` 就只改顺序。 */
export interface HomeLayoutPatch {
  /** 改哪一个面;缺省发现页(旧客户端的语义)。 */
  readonly board?: HomeBoard;
  /** 读到的 revision;不给表示无条件提交(仍会自增)。 */
  readonly baseRevision?: number;
  /** 目录的完整排列:seed + 注册 id 各出现一次(含禁用的)。残留行可以不列,不会丢。 */
  readonly order?: readonly string[];
  /** 按 id 打的补丁;键必须是目录 id(残留行不可打补丁)。 */
  readonly cards?: Readonly<Record<string, { readonly enabled?: boolean; readonly span?: 1 | 2 }>>;
}

/**
 * 宿主卡片服务。
 *
 * `subscribe` 只报**目录**变化(注册/卸载一张卡),`subscribeLayout` 报目录与布局两者
 * —— 控制 dataset 要的是后者,而只画目录的界面不必因为别人拖了一下就重算。
 */
export interface InvestHomeCardsService {
  /** 注册一张卡的宿主元数据;返回幂等撤销函数。 */
  register(card: HomeCardRegistration): () => void;
  /** 某个面的目录投影(默认顺序,与布局无关);同步查询,不读 DB。 */
  cards(board?: HomeBoard): readonly HomeCardView[];
  /** 读某个面的布局;补上目录里缺的行,不写库。缺省发现页。 */
  readLayout(board?: HomeBoard): Promise<HomeLayoutSnapshot>;
  /** 应用补丁并写库;参数非法抛 `bad-args`,revision 过期抛 `stale-revision`。 */
  setLayout(input: HomeLayoutPatch): Promise<HomeLayoutSnapshot>;
  /** 写回某个面注册表的默认行;参数非法抛 `bad-args`。 */
  resetLayout(baseRevision?: number, board?: HomeBoard): Promise<HomeLayoutSnapshot>;
  /** 订阅目录变化(任何面);返回退订函数。 */
  subscribe(listener: () => void): () => void;
  /**
   * 订阅布局**与**目录变化(写成功、注册/卸载都会触发)。参数是变动的面 ——
   * 控制 dataset 按面过滤,不必每次重读另一面的布局。
   */
  subscribeLayout(listener: (board: HomeBoard) => void): () => void;
  /** 能力清单;宿主健康面与 agent 自检读它,只增不减。 */
  readonly features: readonly string[];
}

/** 造服务的选项。 */
export interface CreateHomeCardsServiceOptions {
  /** 布局存储(权威行)。 */
  readonly db: LayoutDb;
  /** 卡片注册表(目录与默认行)。 */
  readonly registry: HomeCardRegistry;
  /** 核心此刻已注册的 dataset 投影;每次读取时现取,不缓存。 */
  readonly datasets: () => readonly DatasetInfo[];
  /** 核心此刻已注册的场景投影;缺省按没有场景处理。 */
  readonly scenes?: () => readonly SceneInfo[];
  /** 订阅者抛错的诊断出口;缺省静默(不写 `console`)。 */
  readonly warn?: (message: string) => void;
}

/**
 * 服务的能力清单(Spec §6.2)。
 *
 * `cards` = 目录投影与注册;`layout` = 读写/重置;`actions` = `home.cards.*` 三条宿主动作;
 * `catalog` = 期望目录 + joined 视图。宿主据此决定要不要暴露布局动作与发现面,所以在旧版本
 * 上多一个可探测项就够了,不需要版本号。
 *
 * **只增不减**:消费方用 `includes()` 探测,删掉一项等于让旧界面静默降级。
 */
const FEATURES: readonly string[] = Object.freeze(['cards', 'layout', 'actions', 'catalog', 'hotboard']);

/** 补丁里的 board;认不出是 `bad-args`,缺省发现页(旧客户端的语义)。 */
function boardOfPatch(input: HomeLayoutPatch): HomeBoard {
  if (input.board === undefined) return DEFAULT_HOME_BOARD;
  const board = homeBoardOf(input.board);
  if (board === undefined) throw new BadLayoutArgsError('board 只允许 \'discover\' 或 \'hotboard\'');
  return board;
}

/** 请求参数不合法。路由/动作层按 `code` 折成 400 / `bad-args`。 */
export class BadLayoutArgsError extends Error {
  readonly code = 'bad-args';

  constructor(message: string) {
    super(message);
    this.name = 'BadLayoutArgsError';
  }
}

/** 把异常折成一句可读文本(不 value-import 核心的 describeError)。 */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 普通 JSON 对象(`JSON.parse` 的结果可以,数组/类实例不行)。 */
function isPlainObject(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertPlainObject(value: unknown, what: string): asserts value is Readonly<Record<string, unknown>> {
  if (!isPlainObject(value)) throw new BadLayoutArgsError(`${what} 必须是对象`);
}

function assertBaseRevision(value: unknown): asserts value is number | undefined {
  if (value === undefined) return;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new BadLayoutArgsError('baseRevision 必须是非负整数');
  }
}

/** 把行里缺的目录行补在末尾;按 id 去重,不改变已有行的顺序。 */
function withMissingCards(
  rows: readonly LayoutRow[],
  defaults: readonly LayoutRow[],
): LayoutRow[] {
  const merged = rows.map((row) => ({ ...row }));
  const known = new Set(rows.map((row) => row.id));
  for (const row of defaults) {
    if (known.has(row.id)) continue;
    known.add(row.id);
    merged.push({ id: row.id, enabled: row.enabled, span: row.span });
  }
  return merged;
}

/** 两份行是否逐项相同(顺序、id、启停、跨度)。 */
function sameRows(left: readonly LayoutRow[], right: readonly LayoutRow[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((row, index) => {
    const other = right[index];
    return other !== undefined && row.id === other.id && row.enabled === other.enabled && row.span === other.span;
  });
}

/**
 * 校验补丁并算出下一份行。
 *
 * `order` 的判据只针对**目录 id**:界面从 `catalog` 拿到哪些卡,就只需要把哪些卡列全。
 * 库里残留的已卸载插件行**不要求**出现 —— 否则它们的查看页永远过不了校验、布局再也
 * 保存不了;没提到的残留行按库里相对顺序补在末尾,永远不丢。反过来,给残留行打 `cards`
 * 补丁仍是 `bad-args`:客户端根本拿不到它的目录元数据,那种写入只可能是拼错了 id。
 *
 * @param current - 已补齐目录行的当前行。
 * @param catalogIds - 目录 id(seed + 注册,有序;每个都必须出现在 `order` 里)。
 * @param input - 原样来自 wire 的补丁。
 * @returns 有序的下一份行;不合法时抛 {@link BadLayoutArgsError}。
 */
function applyPatch(
  current: readonly LayoutRow[],
  catalogIds: readonly string[],
  input: Readonly<Record<string, unknown>>,
): readonly LayoutRow[] {
  /** 行在补丁阶段必须可写(只在内存里,写出去时再收窄回 `LayoutRow`)。 */
  interface MutableRow {
    id: string;
    enabled: boolean;
    span: 1 | 2;
  }

  const catalog = new Set(catalogIds);
  const candidates: MutableRow[] = current.map((row) => ({ ...row }));
  const byId = new Map(candidates.map((row) => [row.id, row]));

  const order = input['order'];
  if (order !== undefined) {
    if (!Array.isArray(order)) throw new BadLayoutArgsError('order 必须是数组');
    const seen = new Set<string>();
    const ordered: MutableRow[] = [];
    for (const value of order as unknown[]) {
      if (typeof value !== 'string' || value === '') {
        throw new BadLayoutArgsError('order 里的每一项都必须是非空字符串');
      }
      // 既不在目录、也不在库里:纯粹的未知 id。
      const row = byId.get(value);
      if (row === undefined) throw new BadLayoutArgsError(`order 里的 '${value}' 不在当前卡片集合里`);
      if (seen.has(value)) throw new BadLayoutArgsError(`order 里的 '${value}' 出现了两次`);
      seen.add(value);
      ordered.push(row);
    }
    // 目录卡片必须全在:半份 order 会静默丢卡,是这里最不能容忍的一类写。
    const missing = catalogIds.filter((id) => !seen.has(id));
    if (missing.length > 0) {
      throw new BadLayoutArgsError(
        `order 不是当前目录的完整排列(缺少 '${missing[0]}',需要 ${catalogIds.length} 张目录卡片)`,
      );
    }
    candidates.length = 0;
    candidates.push(...ordered);
    // 没被 order 提到的残留行:按库里相对顺序补在末尾(提到的已按 order 的位置排好)。
    for (const row of current) {
      if (catalog.has(row.id) || seen.has(row.id)) continue;
      seen.add(row.id);
      const stored = byId.get(row.id);
      if (stored !== undefined) candidates.push(stored);
    }
  }

  const patches = input['cards'];
  if (patches !== undefined) {
    assertPlainObject(patches, 'cards');
    for (const [id, change] of Object.entries(patches)) {
      if (!catalog.has(id)) throw new BadLayoutArgsError(`cards 里的 '${id}' 不是目录卡片`);
      const row = byId.get(id);
      if (row === undefined) throw new BadLayoutArgsError(`cards 里的 '${id}' 不在当前卡片集合里`);
      assertPlainObject(change, `cards['${id}']`);
      const enabled = change['enabled'];
      const span = change['span'];
      if (enabled !== undefined && typeof enabled !== 'boolean') {
        throw new BadLayoutArgsError(`cards['${id}'].enabled 必须是布尔`);
      }
      if (span !== undefined && span !== 1 && span !== 2) {
        throw new BadLayoutArgsError(`cards['${id}'].span 只允许 1 或 2`);
      }
      // 只改行里的三个字段;别把视图字段(available/position)写进库。
      if (enabled !== undefined) row.enabled = enabled;
      if (span !== undefined) row.span = span;
    }
  }

  return candidates;
}

/**
 * 造一个卡片服务。
 * @param options - DB、注册表、dataset 投影与诊断出口。
 * @returns 服务。
 */
export function createHomeCardsService(options: CreateHomeCardsServiceOptions): InvestHomeCardsService {
  const { db, registry } = options;
  const datasets = options.datasets;
  const scenes = options.scenes ?? (() => []);
  const warn = options.warn ?? (() => {});

  const catalogListeners = new Set<() => void>();
  const layoutListeners = new Set<(board: HomeBoard) => void>();

  const notify = (listeners: ReadonlySet<() => void>, what: string): void => {
    // 先复制:listener 在通知里退订自己(极常见)不该让迭代跳过别人。
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        warn(`home cards: ${what}订阅者抛错,已隔离(${describeError(error)})`);
      }
    }
  };

  const notifyLayout = (board: HomeBoard): void => {
    for (const listener of [...layoutListeners]) {
      try {
        listener(board);
      } catch (error) {
        warn(`home cards: 布局订阅者抛错,已隔离(${describeError(error)})`);
      }
    }
  };

  /*
   * 服务的生命周期与 DB/注册表一致,所以这里不保退订句柄;两者 dispose 时都会清掉
   * 自己的 listener,残留的只是一次闭包引用,不会在释放后还被通知。
   */
  void db.subscribe((board) => notifyLayout(board));
  void registry.subscribe((board) => {
    notify(catalogListeners, '目录');
    // 注册/卸载只影响一张卡所属的面;`undefined`(释放)按两个面都通知。
    if (board === undefined) {
      notifyLayout('discover');
      notifyLayout('hotboard');
      return;
    }
    notifyLayout(board);
  });

  const snapshotOf = (board: HomeBoard, base: LayoutDbSnapshot): HomeLayoutSnapshot => {
    const rows = withMissingCards(base.cards, registry.defaults(board));
    return {
      board,
      revision: base.revision,
      persisted: base.persisted,
      status: base.status,
      cards: rows,
      catalog: registry.views(board, rows, datasets(), scenes()),
      ...(base.detail === undefined ? {} : { detail: base.detail }),
    };
  };

  return {
    features: FEATURES,

    register: (card) => registry.register(card),

    cards: (board = DEFAULT_HOME_BOARD) => registry.views(board, registry.defaults(board), datasets(), scenes()),

    async readLayout(board = DEFAULT_HOME_BOARD) {
      return snapshotOf(board, await db.read(board));
    },

    async setLayout(input) {
      assertPlainObject(input, '布局补丁');
      // 先把参数判死(非法写不碰库),再读当前行补齐目录行,最后交给 DB 做 CAS。
      assertBaseRevision(input.baseRevision);
      const board = boardOfPatch(input);
      const defaults = registry.defaults(board);
      const base = await db.read(board);
      const current = withMissingCards(base.cards, defaults);
      const patch = applyPatch(current, defaults.map((row) => row.id), input);
      /*
       * 没有 `order`、补丁也没改到任何一行 = 空写。它不该涨 revision:那会让每个开着的
       * 页面白重读一帧,也让并发的写者白拿一次 `stale-revision`。但**冲突检查仍要做**
       * —— `baseRevision` 过期时「什么也没改」不能变成「静默成功」。
       *
       * 给了 `order` 就算一次显式排序命令(即使与当前顺序相同),照常写;这样「保存」
       * 的语义不会被悄悄改成「可能什么都没发生」。
       */
      if (input.order === undefined && sameRows(current, patch)) {
        if (input.baseRevision !== undefined && input.baseRevision !== base.revision) {
          throw new StaleLayoutRevisionError(base.revision);
        }
        return snapshotOf(board, base);
      }
      const written = await db.write({
        board,
        ...(input.baseRevision === undefined ? {} : { baseRevision: input.baseRevision }),
        cards: patch,
      });
      return snapshotOf(board, written);
    },

    async resetLayout(baseRevision, board = DEFAULT_HOME_BOARD) {
      assertBaseRevision(baseRevision);
      const written = await db.reset(baseRevision, board);
      return snapshotOf(board, written);
    },

    subscribe(listener) {
      catalogListeners.add(listener);
      return () => {
        catalogListeners.delete(listener);
      };
    },

    subscribeLayout(listener) {
      layoutListeners.add(listener);
      return () => {
        layoutListeners.delete(listener);
      };
    },
  };
}
