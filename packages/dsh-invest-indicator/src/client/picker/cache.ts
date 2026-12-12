/**
 * 指标库页缓存：内存 + IndexedDB，60 秒。
 *
 * 数据库是权威；缓存只让二次打开先出列表。IndexedDB 不可用（隐私模式 / 容量）
 * 时静默退回内存，界面继续走网络。
 *
 * @module dsh-invest-indicator/client/picker/cache
 */

import type { LibraryPage, LibraryQuery } from './library.ts';

const DB_NAME = 'dsh-invest-indicators';
const STORE = 'pages';
const TTL = 60_000;

const memory = new Map<string, { at: number; page: LibraryPage }>();
let workspaceKey = '';

/** 设置工作区键；由包入口从核心会话面注入。 */
export function setIndicatorCacheWorkspace(workspace: string | undefined): void {
  workspaceKey = workspace ?? '';
}

/** 查询的缓存键。 */
export function indicatorCacheKey(query: LibraryQuery): string {
  return `${workspaceKey}|${JSON.stringify(query)}`;
}

/** 打开 IndexedDB；不可用时返回 undefined。 */
function openDb(): Promise<IDBDatabase | undefined> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(undefined);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

/** 读缓存。 */
export async function readPage(key: string): Promise<LibraryPage | undefined> {
  const local = memory.get(key);
  if (local !== undefined && Date.now() - local.at < TTL) return local.page;
  const db = await openDb();
  if (db === undefined) return undefined;
  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      request.onsuccess = () => {
        const value = request.result as { at?: number; page?: LibraryPage } | undefined;
        if (value?.page !== undefined && typeof value.at === 'number' && Date.now() - value.at < TTL) {
          memory.set(key, { at: value.at, page: value.page });
          resolve(value.page);
        } else {
          resolve(undefined);
        }
      };
      request.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

/** 写缓存；失败只忽略。 */
export async function writePage(key: string, page: LibraryPage): Promise<void> {
  memory.set(key, { at: Date.now(), page });
  const db = await openDb();
  if (db === undefined) return;
  try {
    db.transaction(STORE, 'readwrite').objectStore(STORE).put({ at: Date.now(), page }, key);
  } catch {
    // quota / 隐私模式：下一次走网络。
  }
}

/** 清空（测试与来源变更后）。 */
export function clearIndicatorCache(): void {
  memory.clear();
  if (typeof indexedDB === 'undefined') return;
  void openDb().then((db) => {
    if (db === undefined) return;
    try { db.transaction(STORE, 'readwrite').objectStore(STORE).clear(); } catch { /* 忽略 */ }
  });
}
