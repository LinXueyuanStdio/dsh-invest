import { open, stat, truncate, unlink } from 'node:fs/promises';
import { parseExecutorSessionHeader, type ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import {
  PersistenceError,
  type ExecutorSessionPersistence,
  type ExecutorSessionWriter,
} from 'dsh-invest-executor-session-persistence';
import { acquireSessionLock, type SessionLock } from './lock.ts';
import { listGenerations, projectDirectory, sessionDirectory, sessionFile, SessionPathError } from './paths.ts';
import { listSessionSummaries, readSessionLog, type LoadedSession, type SessionSummaryCacheEntry } from './reader.ts';
import type { WarningSink } from './types.ts';

export interface JsonlExecutorSessionPersistenceOptions {
  root: string;
  project: string | null;
  onWarning?: WarningSink;
}

function io(detail: string, cause?: unknown): PersistenceError {
  return new PersistenceError('io', detail, cause === undefined ? undefined : { cause });
}

function asIo(error: unknown): PersistenceError {
  if (error instanceof SessionPathError) return io(error.message, error);
  if (error instanceof PersistenceError) return error;
  return io(error instanceof Error ? error.message : String(error), error);
}

function queueRunner(): <T>(work: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const next = tail.then(work);
    tail = next.then(() => undefined, () => undefined);
    return next;
  };
}

/** 纯 JSONL backend：header 第一行，之后每行一条事件。 */
export function createJsonlExecutorSessionPersistence(
  options: JsonlExecutorSessionPersistenceOptions,
): ExecutorSessionPersistence {
  const { root, project } = options;
  /**
   * 列表摘要缓存：按最新一代 JSONL 的 stat 身份复用。
   *
   * 上层（策略页）每 5 秒拉一次列表，没有它就会每 5 秒把每条会话的整份日志重读
   * 一遍。缓存只活在本实例；追加会让 size/mtime 变化，自然失效。
   */
  const summaryCache = new Map<string, SessionSummaryCacheEntry>();
  /**
   * 整份日志的读缓存：`inspect`/列表会反复读同一条会话的 events + header。
   * 文件身份（路径 + mtime + size）不变就复用解析结果；追加或换代自然失效。
   */
  const readCache = new Map<string, { file: string; mtimeMs: number; size: number; loaded: LoadedSession }>();

  function directoryOf(id: string): string {
    return sessionDirectory(root, project, id);
  }

  async function highestGeneration(directory: string): Promise<number | undefined> {
    const generations = await listGenerations(directory);
    return generations.at(-1);
  }

  /** 读一份日志，按文件身份复用解析结果。 */
  async function loadCached(id: string): Promise<LoadedSession> {
    const directory = directoryOf(id);
    const generation = await highestGeneration(directory);
    if (generation === undefined) throw new PersistenceError('not-found', id);
    const file = sessionFile(directory, generation);
    const info = await stat(file);
    const cached = readCache.get(id);
    if (cached !== undefined && cached.file === file && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
      return cached.loaded;
    }
    const loaded = await readSessionLog(file, options);
    readCache.set(id, { file, mtimeMs: info.mtimeMs, size: info.size, loaded });
    return loaded;
  }

  function makeWriter(
    header: ExecutorSessionHeader,
    directory: string,
    generation: number,
    lastSeq: number,
    materialized: boolean,
    lock: SessionLock,
  ): ExecutorSessionWriter {
    let closed = false;
    let isMaterialized = materialized;
    let tail = lastSeq;
    const enqueue = queueRunner();
    const file = sessionFile(directory, generation);

    async function writeHeaderOnly(): Promise<void> {
      const handle = await open(file, 'a');
      try {
        await handle.writeFile(`${JSON.stringify(header)}\n`);
        await handle.sync();
      } finally {
        await handle.close();
      }
    }

    return {
      executorSessionId: header.executorSessionId,
      header,
      async append(events) {
        if (closed) throw new PersistenceError('closed', header.executorSessionId);
        if (events.length === 0) return;
        return enqueue(async () => {
          if (closed) throw new PersistenceError('closed', header.executorSessionId);
          let expected = tail + 1;
          for (const event of events) {
            if (event.seq !== expected) {
              throw new PersistenceError('duplicate', `expected seq ${String(expected)}`);
            }
            expected += 1;
          }
          let sizeBefore = 0;
          try {
            sizeBefore = (await stat(file)).size;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw asIo(error);
          }
          let handle;
          try {
            handle = await open(file, 'a');
            if (sizeBefore === 0) await handle.writeFile(`${JSON.stringify(header)}\n`);
            for (const event of events) await handle.writeFile(`${JSON.stringify(event)}\n`);
            await handle.sync();
          } catch (error) {
            if (handle !== undefined) await handle.close().catch(() => undefined);
            if (sizeBefore === 0) await unlink(file).catch(() => undefined);
            else await truncate(file, sizeBefore).catch(() => undefined);
            throw asIo(error);
          }
          await handle.close();
          isMaterialized = true;
          tail = events.at(-1)!.seq;
        });
      },
      async flush() {
        if (closed) throw new PersistenceError('closed', header.executorSessionId);
        return enqueue(async () => {
          if (closed) throw new PersistenceError('closed', header.executorSessionId);
          try {
            if (isMaterialized) {
              const handle = await open(file, 'a');
              try {
                await handle.sync();
              } finally {
                await handle.close();
              }
              return;
            }
            await writeHeaderOnly();
            isMaterialized = true;
          } catch (error) {
            throw asIo(error);
          }
        });
      },
      async close() {
        if (closed) return;
        closed = true;
        try {
          await enqueue(async () => undefined);
        } finally {
          await lock.release().catch((error: unknown) => {
            throw io('cannot release session lock', error);
          });
        }
      },
    };
  }

  return {
    async create(header) {
      const parsed = parseExecutorSessionHeader(header);
      let directory: string;
      try {
        directory = directoryOf(parsed.executorSessionId);
      } catch (error) {
        throw asIo(error);
      }
      try {
        if ((await listGenerations(directory)).length > 0) throw new PersistenceError('duplicate', parsed.executorSessionId);
      } catch (error) {
        throw asIo(error);
      }
      let lock: SessionLock;
      try {
        lock = await acquireSessionLock(directory);
      } catch (error) {
        throw asIo(error);
      }
      return makeWriter(parsed, directory, 1, 0, false, lock);
    },
    async open(id) {
      let directory: string;
      let generation: number;
      let file: string;
      let loaded;
      try {
        directory = directoryOf(id);
        const highest = await highestGeneration(directory);
        if (highest === undefined) throw new PersistenceError('not-found', id);
        generation = highest;
        file = sessionFile(directory, generation);
        loaded = await readSessionLog(file, options);
      } catch (error) {
        throw asIo(error);
      }
      let lock: SessionLock;
      try {
        lock = await acquireSessionLock(directory);
      } catch (error) {
        throw asIo(error);
      }
      try {
        const size = (await stat(file)).size;
        if (loaded.validBytes < size) await truncate(file, loaded.validBytes);
      } catch (error) {
        await lock.release().catch(() => undefined);
        throw asIo(error);
      }
      return makeWriter(loaded.header, directory, generation, loaded.events.at(-1)?.seq ?? 0, true, lock);
    },
    async list() {
      try {
        return await listSessionSummaries(projectDirectory(root, project), {
          ...(options.onWarning === undefined ? {} : { onWarning: options.onWarning }),
          cache: summaryCache,
        });
      } catch (error) {
        throw asIo(error);
      }
    },
    async read(id) {
      try {
        return structuredClone((await loadCached(id)).events);
      } catch (error) {
        throw asIo(error);
      }
    },
    async readHeader(id) {
      try {
        return structuredClone((await loadCached(id)).header);
      } catch (error) {
        throw asIo(error);
      }
    },
  };
}
