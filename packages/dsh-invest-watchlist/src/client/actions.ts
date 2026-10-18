/**
 * 行级动作、导入/导出与重置。
 *
 * 所有写都经过 store(→ 核心 `/dsh-invest/watchlist`),没有第二条数据通路。
 * 导入先在本地做一次**结构校验**(schemaVersion/数组/无价格字段),再整份替换;
 * 失败不写、不覆盖。导出只有用户意图,不含任何行情字段。
 *
 * @module dsh-invest-watchlist/client/actions
 */

import type {
  WatchlistDocument,
  WatchlistGroup,
  WatchlistItem,
  WatchlistView,
} from 'dsh-invest/client/service';
import type { Translate } from './i18n.ts';
import type { WatchlistStore } from './store.ts';

/** 一个行级动作。 */
export interface RowAction {
  readonly id: string;
  readonly label: string;
  run(): void | Promise<void>;
  /** 二级动作(例如「移到分组」下的各组)。 */
  readonly children?: readonly RowAction[];
}

/** 造行级动作。 */
export interface RowActionOptions {
  readonly store: WatchlistStore;
  readonly item: WatchlistItem;
  readonly groups: readonly WatchlistGroup[];
  readonly t: Translate;
  /** 点击「在投资工作台打开」;核心缺席时不提供。 */
  readonly openInWorkbench?: () => void;
}

/**
 * 造一行(一条 membership)的动作。
 * @param options - store、item、分组与翻译。
 * @returns 四个顶层动作(移除/置顶/移动/复制),移动带子菜单。
 */
export function createRowActions(options: RowActionOptions): RowAction[] {
  const { store, item, groups, t } = options;
  const pinned = item.pinned === true;
  const others = groups.filter((group) => group.id !== item.groupId);
  const actions: RowAction[] = [
    {
      id: 'watchlist:remove',
      label: t('action.remove'),
      run: async () => { await store.remove([item.id]); },
    },
    {
      id: 'watchlist:pin',
      label: t(pinned ? 'action.unpin' : 'action.pin'),
      run: async () => { await store.pin([item.id], !pinned); },
    },
    {
      id: 'watchlist:move',
      label: t('action.moveTo'),
      run: () => undefined,
      ...(others.length === 0
        ? {}
        : {
          children: others.map((group) => ({
            id: `watchlist:move:${group.id}`,
            label: group.name,
            run: async () => { await store.move([item.id], group.id); },
          })),
        }),
    },
    {
      id: 'watchlist:copy',
      label: t('action.copyCode'),
      run: async () => {
        const raw = String(item.instrumentId);
        const code = raw.includes(':') ? raw.slice(raw.lastIndexOf(':') + 1) : raw;
        await navigator.clipboard?.writeText?.(code);
      },
    },
  ];
  return actions;
}

/** 导出:**只序列化用户意图**。 */
export function serializeDocument(document: WatchlistDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

/** 导入解析结论。 */
export type ImportResult =
  | { readonly ok: true; readonly document: WatchlistDocument }
  | { readonly ok: false; readonly message: string };

/** 出现在文档里就拒绝的字段(与核心同一张表)。 */
const PRICE_FIELDS = ['price', 'pct', 'chg', 'amount', 'turnover', 'vr', 'prevClose', 'open', 'high', 'low', 'volume'];

/** 递归找价格字段。 */
function findPrice(value: unknown, path = '$'): string | undefined {
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const hit = findPrice(value[index], `${path}[${index}]`);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }
  if (typeof value !== 'object' || value === null) return undefined;
  for (const [key, inner] of Object.entries(value)) {
    if (PRICE_FIELDS.includes(key)) return `${path}.${key}`;
    const hit = findPrice(inner, `${path}.${key}`);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

/** 普通对象。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 解析一份导入的 JSON。
 *
 * v1 在本层补上 membership id/addedAt/tags(与核心迁移一致);v2 直接使用。
 * 价格字段、未知版本、结构错误都不写盘。
 * @param text - 文件内容。
 * @param now - 当前时间(v1 的 addedAt 兜底)。
 * @returns 解析结论。
 */
export function parseImportedDocument(text: string, now: number): ImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, message: 'not-json' };
  }
  if (!isRecord(raw)) return { ok: false, message: 'not-object' };
  const price = findPrice(raw);
  if (price !== undefined) return { ok: false, message: `price-field:${price}` };
  const version = raw.schemaVersion;
  if (version !== undefined && version !== 1 && version !== 2) {
    return { ok: false, message: 'unsupported-version' };
  }
  if (!Array.isArray(raw.groups) || !Array.isArray(raw.items)) {
    return { ok: false, message: 'not-watchlist' };
  }
  const nowValue = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now;
  const items = raw.items.map((item, index) => {
    const record = isRecord(item) ? item : {};
    return {
      ...record,
      id: typeof record.id === 'string' && record.id !== '' ? record.id : `m-${index}`,
      addedAt: typeof record.addedAt === 'number' ? record.addedAt : nowValue,
      ...(record.tags === undefined ? { tags: [] } : {}),
    };
  });
  const groups = raw.groups.map((group, index) => {
    const record = isRecord(group) ? group : {};
    return {
      ...record,
      id: typeof record.id === 'string' && record.id !== '' ? record.id : `g-${index}`,
      parentId: typeof record.parentId === 'string' ? record.parentId : null,
      order: typeof record.order === 'number' ? record.order : index,
      name: typeof record.name === 'string' ? record.name : `Group ${index + 1}`,
    };
  });
  const view = isRecord(raw.view)
    ? raw.view as unknown as WatchlistView
    : undefined;
  const labels = isRecord(raw.labels) ? raw.labels : undefined;
  return {
    ok: true,
    document: {
      ...raw,
      schemaVersion: 2,
      revision: typeof raw.revision === 'number' ? raw.revision : 0,
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : nowValue,
      updatedAt: nowValue,
      groups,
      items,
      ...(labels === undefined ? {} : { labels }),
      ...(view === undefined ? {} : { view }),
    } as unknown as WatchlistDocument,
  };
}

/**
 * 造一份空文档(重置用)。默认分组 id 与核心一致(`g-default`)。
 * @param now - 当前时间。
 * @param groupName - 默认分组显示名。
 * @returns 空文档。
 */
export function emptyDocument(now: number, groupName: string): WatchlistDocument {
  return {
    schemaVersion: 2,
    revision: 0,
    createdAt: now,
    updatedAt: now,
    groups: [{ id: 'g-default', name: groupName, parentId: null, order: 0, color: 'accent' }],
    items: [],
    labels: {},
    view: { sort: { key: 'order', dir: 'asc' }, columns: [] },
  };
}

/**
 * 触发一次 JSON 下载(浏览器)。
 * @param filename - 文件名。
 * @param text - 内容。
 */
export function downloadJson(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * 选一个 JSON 文件并读出文本。用户取消时返回 null。
 * @returns 文件内容。
 */
export function pickJsonFile(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.style.display = 'none';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.remove();
      if (file === undefined) {
        resolve(null);
        return;
      }
      void file.text().then(resolve, () => resolve(null));
    });
    document.body.appendChild(input);
    input.click();
  });
}
