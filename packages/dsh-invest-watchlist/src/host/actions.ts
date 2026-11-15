/**
 * 宿主动作:让模型能读/改自选,但**不把整份 10,000 行文档塞进上下文**。
 *
 * 四条动作(`watchlist.list` / `.add` / `.remove` / `.move`)注册进核心的
 * `investActions` 注册表,而不是各注册一个工具:agent 侧只该看到唯一的
 * `invest_action`,能力靠 `list_actions` 在运行期发现。四个独立工具会让工具清单
 * 多出同域条目,而模型每加一条能力就要重新学一遍工具。
 *
 * ## 失败分两种
 *
 * · **调用不成立**(参数不合法、revision 撞车):抛带码的错误,由核心代理翻成
 *   `bad-args` / `stale-revision`;
 * · **调用成立、文件不认**(invalid / unreadable / too-large / io-error):返回业务
 *   拒绝 `{ ok:false, code, message }`,工具层渲染成「未完成(code)」。这些码不在
 *   `ActionErrorCode` 的封闭集合里,硬塞进去只会被折成一句「脚本执行失败」。
 *
 * ## 作用域由服务端从动作上下文解析
 *
 * 只用 `context.cwd`(宿主从 `exec.agent.session.header.cwd` 拿到的绝对路径);
 * 拿不到就落到全局自选。模型**不能**指定路径 —— 否则一次提示词注入就能读写
 * 任意工作区的文件。
 *
 * ## 写操作带 baseRevision
 *
 * 与 HTTP/UI 同一条锁:冲突返回 `stale-revision`,由模型重读后再做,
 * 而不是把别人的改动覆盖掉。
 *
 * @module dsh-invest-watchlist/host/actions
 */

import type { ActionRegistry, ActionRunContext, InvestAction } from 'dsh-invest';
import type {
  WatchlistAddition,
  WatchlistDocument,
  WatchlistHostService,
  WatchlistItem,
  WatchlistOp,
  WatchlistScope,
} from 'dsh-invest/client/service';

/** 一页的默认/最大条数。 */
export const LIST_LIMIT_DEFAULT = 100;
export const LIST_LIMIT_MAX = 500;

/** 本模块会主动抛的失败码(封闭集合里的子集)。 */
type CodedFailure = 'bad-args' | 'not-implemented' | 'stale-revision';

/**
 * 造一个带失败码的错误。
 * @param code - 封闭集合里的码。
 * @param message - 给人看的一句话。
 * @param revision - `stale-revision` 时撞见的当前 revision。
 * @returns 带 `code` 的错误。
 */
function codedError(
  code: CodedFailure,
  message: string,
  revision?: number,
): Error & { code: CodedFailure; revision?: number } {
  const error = new Error(message) as Error & { code: CodedFailure; revision?: number };
  error.code = code;
  if (revision !== undefined) error.revision = revision;
  return error;
}

/** 业务拒绝:工具调用成功、事情没成。 */
interface BusinessFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

/**
 * 造一个业务拒绝。
 * @param code - 文件/文档层自己的码(不进 `ActionErrorCode`)。
 * @param message - 给人看的一句话。
 * @returns 拒绝结果。
 */
function rejected(code: string, message: string): BusinessFailure {
  return { ok: false, code, message };
}

/**
 * 绝对路径判断(不引 `node:path`:本包 src 的 tsconfig 不加载 node 全局类型,
 * 而这里只需要区分「动作上下文给的 cwd 是不是绝对路径」)。
 * @param value - 候选路径。
 * @returns 绝对路径时为 true。
 */
function isAbsolutePath(value: string): boolean {
  return value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value);
}

/** 参数是普通对象。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 非负整数。 */
function integerOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

/** 字符串数组。 */
function stringsOf(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.some((one) => typeof one !== 'string')) return undefined;
  return value as string[];
}

/**
 * 从动作上下文解析作用域。
 * @param context - 宿主给的运行上下文。
 * @returns 工作区(绝对 cwd)或全局。
 */
export function scopeOfContext(context: ActionRunContext | undefined): WatchlistScope {
  const cwd = context?.cwd;
  if (typeof cwd === 'string' && cwd.trim() !== '' && isAbsolutePath(cwd)) {
    return { kind: 'workspace', workspace: cwd };
  }
  return { kind: 'global' };
}

/** 一条 membership 的对外展示(不含价格)。 */
interface ActionItem {
  readonly id: string;
  readonly instrumentId: string;
  readonly provider?: string;
  readonly market?: string;
  readonly groupId: string;
  readonly order: number;
  readonly pinned: boolean;
  readonly note?: string;
  readonly tags?: readonly string[];
  readonly label?: { readonly code: string; readonly name: string; readonly market?: string };
}

/** 把文档切成模型可读的一页。 */
function pageOf(
  document: WatchlistDocument,
  limit: number,
  offset: number,
): {
  revision: number;
  total: number;
  offset: number;
  limit: number;
  groups: WatchlistDocument['groups'];
  items: ActionItem[];
} {
  const page = document.items.slice(offset, offset + limit);
  return {
    revision: document.revision,
    total: document.items.length,
    offset,
    limit,
    groups: document.groups,
    items: page.map((item: WatchlistItem) => {
      const label = document.labels?.[String(item.instrumentId)];
      return {
        id: item.id,
        instrumentId: String(item.instrumentId),
        ...(item.provider === undefined ? {} : { provider: item.provider }),
        ...(item.market === undefined ? {} : { market: item.market }),
        groupId: item.groupId,
        order: item.order,
        pinned: item.pinned === true,
        ...(item.note === undefined ? {} : { note: item.note }),
        ...(item.tags === undefined ? {} : { tags: item.tags }),
        ...(label === undefined ? {} : {
          label: {
            code: label.code,
            name: label.name,
            ...(label.market === undefined ? {} : { market: label.market }),
          },
        }),
      };
    }),
  };
}

/** 写结果 → 动作结果(冲突抛错,其余折成业务拒绝)。 */
function commitResult(result: Awaited<ReturnType<WatchlistHostService['commit']>>): unknown {
  if (result.ok) return { revision: result.document.revision };
  if (result.code === 'stale-revision') {
    throw codedError(
      'stale-revision',
      result.revision === undefined ? result.message : `${result.message}(当前 revision ${result.revision})`,
      result.revision,
    );
  }
  return rejected(result.code, result.message);
}

/** `items` 参数 → additions。 */
function additionsOf(value: unknown): WatchlistAddition[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const additions: WatchlistAddition[] = [];
  for (const entry of value) {
    const record = recordOf(entry);
    if (record === undefined) return undefined;
    if (typeof record['instrumentId'] !== 'string' || record['instrumentId'] === '') return undefined;
    if (typeof record['groupId'] !== 'string' || record['groupId'] === '') return undefined;
    additions.push({
      instrumentId: record['instrumentId'] as never,
      ...(typeof record['provider'] === 'string' && record['provider'].trim() !== ''
        ? { provider: record['provider'].trim() }
        : {}),
      ...(typeof record['market'] === 'string' && record['market'].trim() !== ''
        ? { market: record['market'].trim() }
        : {}),
      groupId: record['groupId'],
      ...(typeof record['note'] === 'string' ? { note: record['note'] } : {}),
      ...(stringsOf(record['tags']) === undefined ? {} : { tags: stringsOf(record['tags']) as string[] }),
    });
  }
  return additions;
}

/**
 * 造四条宿主动作。
 * @param service - host 自选服务。
 * @returns 动作定义。
 */
export function createWatchlistActions(service: WatchlistHostService): InvestAction[] {
  const list: InvestAction = {
    name: 'watchlist.list',
    side: 'host',
    title: '列出自选的分组与条目(分页);不含价格',
    args: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, description: `每页条数,默认 ${LIST_LIMIT_DEFAULT},最大 ${LIST_LIMIT_MAX}` },
        offset: { type: 'integer', minimum: 0, description: '从第几条开始,默认 0' },
      },
    },
    idempotency: 'pure',
    timeoutMs: 10_000,
    async run(args, context) {
      const input = recordOf(args) ?? {};
      const rawLimit = input['limit'];
      const rawOffset = input['offset'];
      const limit = rawLimit === undefined
        ? LIST_LIMIT_DEFAULT
        : Math.min(LIST_LIMIT_MAX, Math.max(1, integerOf(rawLimit) ?? LIST_LIMIT_DEFAULT));
      const offset = rawOffset === undefined ? 0 : (integerOf(rawOffset) ?? 0);
      if (rawLimit !== undefined && integerOf(rawLimit) === undefined) {
        throw codedError('bad-args', 'limit 必须是非负整数');
      }
      if (rawOffset !== undefined && integerOf(rawOffset) === undefined) {
        throw codedError('bad-args', 'offset 必须是非负整数');
      }
      const read = await service.get(scopeOfContext(context));
      if (!read.ok) {
        if (read.code === 'not-implemented') throw codedError('not-implemented', read.message);
        return rejected(read.code, read.message);
      }
      return pageOf(read.document, limit, offset);
    },
  };

  const add: InvestAction = {
    name: 'watchlist.add',
    side: 'host',
    title: '加自选 membership(baseRevision 必填;同组重复被拒)',
    args: {
      type: 'object',
      required: ['items', 'baseRevision'],
      properties: {
        baseRevision: { type: 'integer', minimum: 0, description: '读到的文档 revision' },
        items: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['instrumentId', 'groupId'],
            properties: {
              instrumentId: { type: 'string', description: '标的 id,例如 binance:BTCUSDT 或 tencent:600519' },
              provider: { type: 'string', description: '行情来源 id(目录里选出来时带上,例如 binance)' },
              market: { type: 'string', description: '规范市场键(目录里选出来时带上,例如 spot / linear-usdt)' },
              groupId: { type: 'string', description: '目标分组 id(从 watchlist.list 的分组里选)' },
              note: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    },
    idempotency: 'mutable',
    timeoutMs: 15_000,
    async run(args, context) {
      const input = recordOf(args);
      if (input === undefined) throw codedError('bad-args', '参数必须是对象');
      const baseRevision = integerOf(input['baseRevision']);
      if (baseRevision === undefined) throw codedError('bad-args', 'baseRevision 必须是非负整数');
      const additions = additionsOf(input['items']);
      if (additions === undefined || additions.length === 0) {
        throw codedError('bad-args', 'items 必须是非空数组,每项含 instrumentId 与 groupId');
      }
      const ops: WatchlistOp[] = [{ kind: 'add', items: additions }];
      return commitResult(await service.commit(scopeOfContext(context), ops, baseRevision));
    },
  };

  const remove: InvestAction = {
    name: 'watchlist.remove',
    side: 'host',
    title: '按 membership id 删;只给 instrumentId 时删它所有 membership',
    args: {
      type: 'object',
      required: ['baseRevision'],
      properties: {
        baseRevision: { type: 'integer', minimum: 0 },
        itemIds: { type: 'array', items: { type: 'string' }, description: 'membership id 列表' },
        instrumentId: { type: 'string', description: '要删掉全部分组记录的标的 id' },
      },
    },
    idempotency: 'mutable',
    timeoutMs: 15_000,
    async run(args, context) {
      const input = recordOf(args);
      if (input === undefined) throw codedError('bad-args', '参数必须是对象');
      const baseRevision = integerOf(input['baseRevision']);
      if (baseRevision === undefined) throw codedError('bad-args', 'baseRevision 必须是非负整数');
      const itemIds = stringsOf(input['itemIds']);
      const instrumentId = input['instrumentId'];
      if (itemIds !== undefined && itemIds.length > 0) {
        return commitResult(await service.commit(
          scopeOfContext(context),
          [{ kind: 'remove', itemIds }],
          baseRevision,
        ));
      }
      if (typeof instrumentId === 'string' && instrumentId !== '') {
        return commitResult(await service.commit(
          scopeOfContext(context),
          [{ kind: 'remove-instrument', instrumentId: instrumentId as never }],
          baseRevision,
        ));
      }
      throw codedError('bad-args', '需要 itemIds(非空)或 instrumentId 之一');
    },
  };

  const move: InvestAction = {
    name: 'watchlist.move',
    side: 'host',
    title: '改 membership 的 groupId(不复制)',
    args: {
      type: 'object',
      required: ['itemIds', 'groupId', 'baseRevision'],
      properties: {
        baseRevision: { type: 'integer', minimum: 0 },
        itemIds: { type: 'array', minItems: 1, items: { type: 'string' } },
        groupId: { type: 'string' },
      },
    },
    idempotency: 'mutable',
    timeoutMs: 15_000,
    async run(args, context) {
      const input = recordOf(args);
      if (input === undefined) throw codedError('bad-args', '参数必须是对象');
      const baseRevision = integerOf(input['baseRevision']);
      if (baseRevision === undefined) throw codedError('bad-args', 'baseRevision 必须是非负整数');
      const itemIds = stringsOf(input['itemIds']);
      const groupId = input['groupId'];
      if (itemIds === undefined || itemIds.length === 0) throw codedError('bad-args', 'itemIds 必须是非空字符串数组');
      if (typeof groupId !== 'string' || groupId === '') throw codedError('bad-args', 'groupId 必须是非空字符串');
      return commitResult(await service.commit(
        scopeOfContext(context),
        [{ kind: 'move', itemIds, groupId }],
        baseRevision,
      ));
    },
  };

  return [list, add, remove, move];
}

/** 收窄成 host 自选服务(形状再证)。 */
export function watchlistServiceOf(value: unknown): WatchlistHostService | undefined {
  const record = recordOf(value);
  if (record === undefined) return undefined;
  if (typeof record['get'] !== 'function') return undefined;
  if (typeof record['commit'] !== 'function') return undefined;
  return value as WatchlistHostService;
}

/** 收窄成宿主动作注册表(只认本模块真正会用的那一个方法)。 */
export function actionRegistryOf(value: unknown): ActionRegistry | undefined {
  const record = recordOf(value);
  return record !== undefined && typeof record['register'] === 'function'
    ? value as ActionRegistry
    : undefined;
}

/**
 * 把四条宿主动作注册进核心的 `investActions`。
 *
 * **全有或全无**:注册表对同名动作抛错(重挂载/装了两份),这时不能留下前三条
 * 已注册、第四条没有的半截状态 —— 先把已注册的撤掉再把错抛给调用方。
 * @param registry - 宿主动作注册表。
 * @param service - host 自选服务。
 * @returns 幂等 disposer。
 */
export function registerWatchlistActions(
  registry: ActionRegistry,
  service: WatchlistHostService,
): () => void {
  const disposers: Array<() => void> = [];
  try {
    for (const action of createWatchlistActions(service)) {
      disposers.push(registry.register(action));
    }
  } catch (error) {
    for (const dispose of disposers.reverse()) {
      try {
        dispose();
      } catch {
        /* 已清理 */
      }
    }
    throw error;
  }
  return () => {
    for (const dispose of disposers.reverse()) {
      try {
        dispose();
      } catch {
        /* 已清理 */
      }
    }
  };
}
