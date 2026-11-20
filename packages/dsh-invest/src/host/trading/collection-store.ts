/**
 * 交易集合文件（accounts.json / strategies.json）的 CAS 存储。
 *
 * 读：文件不存在是第一次使用，返回空集合；JSON 坏或条目形状坏则大声抛错，
 * 绝不把坏文件当空集合覆盖。写：tmp → fsync → rename，并用 `revision` 做
 * compare-and-swap；并发保存的后来者会拿到 `stale-revision`，由页面重读。
 *
 * @module dsh-invest/host/trading/collection-store
 */

import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

/** 一次读的快照。 */
export interface CollectionSnapshot<T> {
  readonly items: readonly T[];
  readonly revision: number;
}

/** 集合存储。 */
export interface CollectionStore<T> {
  read(): Promise<CollectionSnapshot<T>>;
  create(value: T, baseRevision: number): Promise<{ value: T; revision: number }>;
  /** 整表替换（带 revision CAS）。归因表这类「一组约束」用它，避免逐条改出中间态。 */
  replaceAll(values: readonly T[], baseRevision: number): Promise<{ items: readonly T[]; revision: number }>;
  update(id: string, patch: Partial<T>, baseRevision: number): Promise<{ value: T; revision: number }>;
  remove(id: string, baseRevision: number): Promise<{ revision: number }>;
}

/** 构造参数。 */
export interface CollectionStoreOptions<T> {
  readonly file: string;
  readonly key: 'accounts' | 'strategies' | 'allocations';
  readonly parse: (raw: unknown) => { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };
  readonly idOf: (value: T) => string;
}

/** 取错误码。 */
function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/** 同目录唯一临时文件。 */
function tempFor(target: string): string {
  return join(dirname(target), `.${basename(target)}.${process.pid}.${randomUUID()}.tmp`);
}

/**
 * 造一个集合存储。
 * @param options - 文件/键/解析器。
 * @returns 存储。
 */
export function createCollectionStore<T>(options: CollectionStoreOptions<T>): CollectionStore<T> {
  const { file, key, parse, idOf } = options;
  let queue: Promise<unknown> = Promise.resolve();

  const enqueue = <R>(task: () => Promise<R>): Promise<R> => {
    const executorSession = queue.then(task);
    queue = executorSession.then(() => undefined, () => undefined);
    return executorSession;
  };

  async function read(): Promise<CollectionSnapshot<T>> {
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return { items: [], revision: 0 };
      throw error;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new Error(`collection file corrupt: ${file}`);
    }
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new Error(`collection file corrupt: ${file}`);
    }
    const record = raw as Record<string, unknown>;
    const list = record[key];
    if (!Array.isArray(list)) throw new Error(`collection file corrupt: ${file}`);
    const items: T[] = [];
    for (const item of list) {
      const parsed = parse(item);
      if (!parsed.ok) throw new Error(`collection item corrupt: ${parsed.message}`);
      items.push(parsed.value);
    }
    const revision = typeof record.revision === 'number' && Number.isSafeInteger(record.revision) ? record.revision : 0;
    return { items, revision };
  }

  async function write(items: readonly T[], revision: number): Promise<void> {
    await mkdir(dirname(file), { recursive: true });
    const temp = tempFor(file);
    try {
      const handle = await open(temp, 'w');
      try {
        await handle.writeFile(`${JSON.stringify({ schemaVersion: 1, revision, [key]: items }, null, 2)}\n`);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temp, file);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  return {
    read,

    create(value, baseRevision) {
      return enqueue(async () => {
        const current = await read();
        if (current.revision !== baseRevision) throw new Error('stale-revision');
        const id = idOf(value);
        if (current.items.some((item) => idOf(item) === id)) throw new Error(`duplicate id: ${id}`);
        const items = [...current.items, value];
        const revision = current.revision + 1;
        await write(items, revision);
        return { value, revision };
      });
    },

    replaceAll(values, baseRevision) {
      return enqueue(async () => {
        const current = await read();
        if (current.revision !== baseRevision) throw new Error('stale-revision');
        const seen = new Set<string>();
        const parsed: T[] = [];
        for (const value of values) {
          const id = idOf(value);
          if (seen.has(id)) throw new Error(`duplicate id: ${id}`);
          seen.add(id);
          const next = parse(value);
          if (!next.ok) throw new Error(`collection item corrupt: ${next.message}`);
          parsed.push(next.value);
        }
        const revision = current.revision + 1;
        await write(parsed, revision);
        return { items: parsed, revision };
      });
    },

    update(id, patch, baseRevision) {
      return enqueue(async () => {
        const current = await read();
        if (current.revision !== baseRevision) throw new Error('stale-revision');
        const index = current.items.findIndex((item) => idOf(item) === id);
        if (index < 0) throw new Error(`not-found: ${id}`);
        const merged = { ...current.items[index], ...patch } as T;
        const parsed = parse(merged);
        if (!parsed.ok) throw new Error(`collection item corrupt: ${parsed.message}`);
        const items = [...current.items];
        items[index] = parsed.value;
        const revision = current.revision + 1;
        await write(items, revision);
        return { value: parsed.value, revision };
      });
    },

    remove(id, baseRevision) {
      return enqueue(async () => {
        const current = await read();
        if (current.revision !== baseRevision) throw new Error('stale-revision');
        const index = current.items.findIndex((item) => idOf(item) === id);
        if (index < 0) throw new Error(`not-found: ${id}`);
        const items = current.items.filter((item) => idOf(item) !== id);
        const revision = current.revision + 1;
        await write(items, revision);
        return { revision };
      });
    },
  };
}
