/**
 * agent tools:让模型能读/改自选,但**不把整份 10,000 行文档塞进上下文**。
 *
 * 四个工具:`watchlist_list` / `watchlist_add` / `watchlist_remove` / `watchlist_move`。
 *
 * ## 作用域由服务端从工具上下文解析
 *
 * 只用 `exec.agent.session.header.cwd`(宿主播建会话时校验过的绝对路径);
 * 拿不到就落到全局自选。模型**不能**指定路径 —— 否则一次提示词注入就能读写
 * 任意工作区的文件。
 *
 * ## 写操作带 baseRevision
 *
 * 与 HTTP/UI 同一条锁:冲突返回 `stale-revision`,由模型重读后再做,
 * 而不是把别人的改动覆盖掉。
 *
 * @module dsh-invest-watchlist/host/tools
 */

import type {
  WatchlistAddition,
  WatchlistDocument,
  WatchlistHostService,
  WatchlistItem,
  WatchlistOp,
  WatchlistScope,
} from 'dsh-invest/client/service';

/** 工具返回的一条内容块(对齐宿主)。 */
export interface ToolContentBlock {
  readonly type: 'text';
  readonly text: string;
}

/** 工具执行上下文的最小切面。 */
export interface ToolRunContextLike {
  readonly agent?: {
    readonly session?: {
      readonly id?: unknown;
      readonly header?: {
        readonly cwd?: unknown;
      };
    };
  };
}

/** 工具结果(与核心宿主工具同一套成功/失败形状)。 */
export type ToolResult =
  | { readonly ok: true; readonly result: unknown; readonly revision?: number }
  | { readonly ok: false; readonly code: string; readonly message: string; readonly retryable: boolean };

/** 工具定义(只写本包用得到的部分)。 */
export interface WatchlistToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  readonly output: {
    readonly schema: Record<string, unknown>;
    render(args: unknown, value: unknown): readonly ToolContentBlock[];
  };
  execute(args: unknown, exec?: ToolRunContextLike): Promise<ToolResult>;
}

/** tools 服务面。 */
export interface ToolsLike {
  register(tool: WatchlistToolDefinition): () => void;
}

/** 一页的默认/最大条数。 */
export const LIST_LIMIT_DEFAULT = 100;
export const LIST_LIMIT_MAX = 500;

/** 失败(带可重试标记)。 */
function fail(code: string, message: string, retryable = false): ToolResult {
  return { ok: false, code, message, retryable };
}

/**
 * 绝对路径判断(不引 `node:path`:本包 src 的 tsconfig 不加载 node 全局类型,
 * 而这里只需要区分「工具给的 cwd 是不是绝对路径」)。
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
 * 从工具上下文解析作用域。
 * @param exec - 宿主给的执行上下文。
 * @returns 工作区(绝对 cwd)或全局。
 */
export function scopeOfContext(exec: ToolRunContextLike | undefined): WatchlistScope {
  const cwd = exec?.agent?.session?.header?.cwd;
  if (typeof cwd === 'string' && cwd.trim() !== '' && isAbsolutePath(cwd)) {
    return { kind: 'workspace', workspace: cwd };
  }
  return { kind: 'global' };
}

/** 一条 membership 的对外展示(不含价格)。 */
interface ToolItem {
  readonly id: string;
  readonly instrumentId: string;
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
  items: ToolItem[];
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

/** 写结果 → 工具结果。 */
function commitResult(result: Awaited<ReturnType<WatchlistHostService['commit']>>): ToolResult {
  if (result.ok) {
    return { ok: true, result: { revision: result.document.revision }, revision: result.document.revision };
  }
  return fail(
    result.code === 'stale-revision' ? 'stale-revision' : 'bad-args',
    result.revision === undefined ? result.message : `${result.message}(当前 revision ${result.revision})`,
    result.code === 'stale-revision',
  );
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
      groupId: record['groupId'],
      ...(typeof record['note'] === 'string' ? { note: record['note'] } : {}),
      ...(stringsOf(record['tags']) === undefined ? {} : { tags: stringsOf(record['tags']) as string[] }),
    });
  }
  return additions;
}

/**
 * 造四个工具定义。
 * @param service - host 自选服务。
 * @returns 工具定义。
 */
export function createWatchlistTools(service: WatchlistHostService): WatchlistToolDefinition[] {
  /** 统一的 render:把结果 JSON 化,便于模型读。 */
  const render = (_args: unknown, value: unknown): readonly ToolContentBlock[] => [
    { type: 'text', text: JSON.stringify(value, null, 2) },
  ];
  const output = { schema: { type: 'object' }, render };

  const list: WatchlistToolDefinition = {
    name: 'watchlist_list',
    description: '列出自选的分组与条目(分页)。返回 membership id、instrumentId、groupId、备注、置顶与显示缓存;不含价格。',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: `每页条数,默认 ${LIST_LIMIT_DEFAULT},最大 ${LIST_LIMIT_MAX}` },
        offset: { type: 'number', description: '从第几条开始,默认 0' },
      },
    },
    output,
    async execute(args, exec) {
      const input = recordOf(args) ?? {};
      const rawLimit = input['limit'];
      const rawOffset = input['offset'];
      const limit = rawLimit === undefined
        ? LIST_LIMIT_DEFAULT
        : Math.min(LIST_LIMIT_MAX, Math.max(1, integerOf(rawLimit) ?? LIST_LIMIT_DEFAULT));
      const offset = rawOffset === undefined ? 0 : (integerOf(rawOffset) ?? 0);
      if (rawLimit !== undefined && integerOf(rawLimit) === undefined) return fail('bad-args', 'limit 必须是非负整数');
      if (rawOffset !== undefined && integerOf(rawOffset) === undefined) return fail('bad-args', 'offset 必须是非负整数');
      const read = await service.get(scopeOfContext(exec));
      if (!read.ok) return fail(read.code, read.message, read.retryable);
      return { ok: true, result: pageOf(read.document, limit, offset) };
    },
  };

  const add: WatchlistToolDefinition = {
    name: 'watchlist_add',
    description: '把一只或多只标的加入自选分组。同一 (groupId, instrumentId) 已存在时返回错误;写操作必须带 baseRevision。',
    parameters: {
      type: 'object',
      required: ['items', 'baseRevision'],
      properties: {
        baseRevision: { type: 'number', description: '读到的文档 revision' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['instrumentId', 'groupId'],
            properties: {
              instrumentId: { type: 'string', description: '标的 id,例如 binance:BTCUSDT 或 tencent:600519' },
              groupId: { type: 'string', description: '目标分组 id(从 watchlist_list 的分组里选)' },
              note: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    },
    output,
    async execute(args, exec) {
      const input = recordOf(args);
      if (input === undefined) return fail('bad-args', '参数必须是对象');
      const baseRevision = integerOf(input['baseRevision']);
      if (baseRevision === undefined) return fail('bad-args', 'baseRevision 必须是非负整数');
      const additions = additionsOf(input['items']);
      if (additions === undefined || additions.length === 0) {
        return fail('bad-args', 'items 必须是非空数组,每项含 instrumentId 与 groupId');
      }
      const ops: WatchlistOp[] = [{ kind: 'add', items: additions }];
      return commitResult(await service.commit(scopeOfContext(exec), ops, baseRevision));
    },
  };

  const remove: WatchlistToolDefinition = {
    name: 'watchlist_remove',
    description: '按 membership id 移除(同一只票在别的组不受影响);只给 instrumentId 时删掉它的所有 membership。',
    parameters: {
      type: 'object',
      required: ['baseRevision'],
      properties: {
        baseRevision: { type: 'number' },
        itemIds: { type: 'array', items: { type: 'string' }, description: 'membership id 列表' },
        instrumentId: { type: 'string', description: '要删掉全部分组记录的标的 id' },
      },
    },
    output,
    async execute(args, exec) {
      const input = recordOf(args);
      if (input === undefined) return fail('bad-args', '参数必须是对象');
      const baseRevision = integerOf(input['baseRevision']);
      if (baseRevision === undefined) return fail('bad-args', 'baseRevision 必须是非负整数');
      const itemIds = stringsOf(input['itemIds']);
      const instrumentId = input['instrumentId'];
      if (itemIds !== undefined && itemIds.length > 0) {
        return commitResult(await service.commit(scopeOfContext(exec), [{ kind: 'remove', itemIds }], baseRevision));
      }
      if (typeof instrumentId === 'string' && instrumentId !== '') {
        return commitResult(await service.commit(
          scopeOfContext(exec),
          [{ kind: 'remove-instrument', instrumentId: instrumentId as never }],
          baseRevision,
        ));
      }
      return fail('bad-args', '需要 itemIds(非空)或 instrumentId 之一');
    },
  };

  const move: WatchlistToolDefinition = {
    name: 'watchlist_move',
    description: '把 membership 移到另一个分组(改 groupId,不复制)。',
    parameters: {
      type: 'object',
      required: ['itemIds', 'groupId', 'baseRevision'],
      properties: {
        baseRevision: { type: 'number' },
        itemIds: { type: 'array', items: { type: 'string' } },
        groupId: { type: 'string' },
      },
    },
    output,
    async execute(args, exec) {
      const input = recordOf(args);
      if (input === undefined) return fail('bad-args', '参数必须是对象');
      const baseRevision = integerOf(input['baseRevision']);
      if (baseRevision === undefined) return fail('bad-args', 'baseRevision 必须是非负整数');
      const itemIds = stringsOf(input['itemIds']);
      const groupId = input['groupId'];
      if (itemIds === undefined || itemIds.length === 0) return fail('bad-args', 'itemIds 必须是非空字符串数组');
      if (typeof groupId !== 'string' || groupId === '') return fail('bad-args', 'groupId 必须是非空字符串');
      return commitResult(await service.commit(
        scopeOfContext(exec),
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

/** 收窄成 tools 服务。 */
export function toolsServiceOf(value: unknown): ToolsLike | undefined {
  const record = recordOf(value);
  return record !== undefined && typeof record['register'] === 'function'
    ? value as ToolsLike
    : undefined;
}

/**
 * 把四个工具注册进宿主。
 * @param tools - 宿主 tools 服务。
 * @param service - host 自选服务。
 * @returns 幂等 disposer。
 */
export function registerWatchlistTools(tools: ToolsLike, service: WatchlistHostService): () => void {
  const disposers = createWatchlistTools(service).map((tool) => tools.register(tool));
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

/** 文档里全部 instrumentId(诊断用)。 */
export function instrumentIdsOf(document: WatchlistDocument): string[] {
  return document.items.map((item) => String(item.instrumentId));
}
