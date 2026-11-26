import { open, readFile, readdir, stat, truncate, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import {
  SessionFormatError,
  detectLogFormat,
  parseExecutorEventLog,
  parseExecutorSessionHeaderLog,
  type ExecutorEventLog,
  type ExecutorSessionHeaderLog,
} from 'dsh-invest-executor-session-format';
import {
  PersistenceError,
  type ExecutorSessionPersistenceLog,
  type ExecutorSessionSummaryLog,
  type ExecutorSessionWriterLog,
} from 'dsh-invest-executor-session-persistence';
import { acquireSessionLock, type SessionLock } from './lock.ts';
import { listGenerations, sessionDirectory, sessionFile, projectDirectory, SessionPathError } from './paths.ts';
import type { ExecutorSessionWarning, WarningSink } from './types.ts';

/**
 * v2 的落盘名固定是 session.v2.jsonl（v2 plan §01），与 header.generation
 * （v2 自己的换代计数）不是同一个数。这里借用 v1 的 generation 路径工具，
 * 所以写死 2；读侧仍按目录里最高的 generation 走，旧代只读。
 */
const Log_GENERATION = 2;

export interface JsonlExecutorSessionPersistenceLogOptions {
  root: string;
  project: string | null;
  onWarning?: WarningSink;
}

interface LoadedSessionLog {
  readonly header: ExecutorSessionHeaderLog;
  readonly events: readonly ExecutorEventLog[];
  readonly validBytes: number;
}

function io(detail: string, cause?: unknown): PersistenceError {
  return new PersistenceError('io', detail, cause === undefined ? undefined : { cause });
}

function asIo(error: unknown): PersistenceError {
  if (error instanceof SessionPathError) return io(error.message, error);
  if (error instanceof PersistenceError) return error;
  return io(error instanceof Error ? error.message : String(error), error);
}

/** legacy-format 是跨代拒绝，不是 I/O：让调用方看见原始错误码，不要折成 io。 */
function asStoreError(error: unknown): PersistenceError | SessionFormatError {
  if (error instanceof SessionFormatError) return error;
  return asIo(error);
}

function queueRunner(): <T>(work: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const next = tail.then(work);
    tail = next.then(() => undefined, () => undefined);
    return next;
  };
}

/** 读取一代 v2 JSONL；header 必须是第一行，v1 出生事实一律拒绝、不迁移。 */
async function readSessionLogLog(
  file: string,
  options: { onWarning?: (warning: ExecutorSessionWarning) => void } = {},
): Promise<LoadedSessionLog> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new PersistenceError('not-found', file);
    throw io(`cannot read ${file}`, error);
  }
  if (text === '') throw io(`session file ${file} is empty`);
  const endsWithNewline = text.endsWith('\n');
  const rawLines = endsWithNewline ? text.slice(0, -1).split('\n') : text.split('\n');
  const headerLine = rawLines[0];
  if (headerLine === undefined || headerLine === '') throw io(`session file ${file} has no header`);

  // 撕裂尾部的唯一判据是「最后一行没有换行」；中间行损坏照旧拒绝，不跳过。
  let lines = rawLines.slice(1);
  let validBytes = Buffer.byteLength(text);
  if (!endsWithNewline) {
    if (rawLines.length === 1) throw io(`session file ${file} has a torn header`);
    lines = rawLines.slice(1, -1);
    validBytes = Buffer.byteLength(text.slice(0, text.lastIndexOf('\n') + 1));
    options.onWarning?.({ code: 'torn-tail', file });
  }

  let parsedHeader: unknown;
  try {
    parsedHeader = JSON.parse(headerLine) as unknown;
  } catch (error) {
    throw io(`invalid header at ${file}`, error);
  }
  // v1 日志只读：先按出生标记判一次代，避免把 v1 折成「损坏的 v2」。
  if (detectLogFormat(parsedHeader) === 'v1') {
    throw new SessionFormatError('legacy-format', `v1 session log is read-only: ${file}`);
  }
  let header: ExecutorSessionHeaderLog;
  try {
    header = parseExecutorSessionHeaderLog(parsedHeader);
  } catch (error) {
    if (error instanceof SessionFormatError && error.code === 'legacy-format') throw error;
    throw io(`invalid header at ${file}`, error);
  }
  const events: ExecutorEventLog[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === undefined || line === '') throw io(`empty event line at ${file}:${String(index + 2)}`);
    try {
      events.push(parseExecutorEventLog(JSON.parse(line) as unknown));
    } catch (error) {
      throw io(`invalid event at ${file}:${String(index + 2)}`, error);
    }
  }
  for (let index = 0; index < events.length; index += 1) {
    if (events[index]!.seq !== index + 1) throw io(`invalid event sequence in ${file}`);
  }
  return { header, events, validBytes };
}

/** 只读扫描 project 目录；跳过未实体化与 v1/坏 session（v1 只报诊断，不迁移）。 */
async function listSessionSummariesLog(
  directory: string,
  options: { onWarning?: (warning: ExecutorSessionWarning) => void } = {},
): Promise<readonly ExecutorSessionSummaryLog[]> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw io(`cannot read ${directory}`, error);
  }
  const summaries: ExecutorSessionSummaryLog[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const session = join(directory, entry.name);
    try {
      const generation = (await listGenerations(session)).at(-1);
      if (generation === undefined) continue;
      const loaded = await readSessionLogLog(sessionFile(session, generation), options);
      summaries.push({
        sessionId: decodeURIComponent(entry.name),
        createdAt: loaded.header.createdAt,
        lastSeq: loaded.events.at(-1)?.seq ?? 0,
      });
    } catch (error) {
      options.onWarning?.({
        code: 'unreadable-session',
        file: session,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return summaries.sort((left, right) => left.createdAt - right.createdAt || left.sessionId.localeCompare(right.sessionId));
}

/** v2 JSONL backend：header 第一行，之后每行一条 v2 事件；v1 只读。 */
export function createJsonlExecutorSessionPersistenceLog(
  options: JsonlExecutorSessionPersistenceLogOptions,
): ExecutorSessionPersistenceLog {
  const { root, project } = options;

  function directoryOf(sessionId: string): string {
    return sessionDirectory(root, project, sessionId);
  }

  async function highestGeneration(directory: string): Promise<number | undefined> {
    const generations = await listGenerations(directory);
    return generations.at(-1);
  }

  async function loadSession(sessionId: string): Promise<LoadedSessionLog> {
    const directory = directoryOf(sessionId);
    const generation = await highestGeneration(directory);
    if (generation === undefined) throw new PersistenceError('not-found', sessionId);
    return readSessionLogLog(sessionFile(directory, generation), options);
  }

  function makeWriter(
    header: ExecutorSessionHeaderLog,
    directory: string,
    generation: number,
    lastSeq: number,
    materialized: boolean,
    lock: SessionLock,
  ): ExecutorSessionWriterLog {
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
      sessionId: header.sessionId,
      header,
      async append(events) {
        if (closed) throw new PersistenceError('closed', header.sessionId);
        if (events.length === 0) return;
        return enqueue(async () => {
          if (closed) throw new PersistenceError('closed', header.sessionId);
          // 整批先校验 seq 并重解析信封：v1 事件（time、无 v）绝不能混进 v2 日志。
          let expected = tail + 1;
          const parsed: ExecutorEventLog[] = [];
          for (const event of events) {
            if (event.seq !== expected) {
              throw new PersistenceError('duplicate', `expected seq ${String(expected)}`);
            }
            expected += 1;
            parsed.push(parseExecutorEventLog(event));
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
            for (const event of parsed) await handle.writeFile(`${JSON.stringify(event)}\n`);
            await handle.sync();
          } catch (error) {
            if (handle !== undefined) await handle.close().catch(() => undefined);
            if (sizeBefore === 0) await unlink(file).catch(() => undefined);
            else await truncate(file, sizeBefore).catch(() => undefined);
            throw asStoreError(error);
          }
          await handle.close();
          isMaterialized = true;
          tail = parsed.at(-1)!.seq;
        });
      },
      async flush() {
        if (closed) throw new PersistenceError('closed', header.sessionId);
        return enqueue(async () => {
          if (closed) throw new PersistenceError('closed', header.sessionId);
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
            throw asStoreError(error);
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
      // 格式错误（含 legacy-format）原样抛出；只有 I/O 才折成 PersistenceError。
      const parsed = parseExecutorSessionHeaderLog(header);
      let directory: string;
      try {
        directory = directoryOf(parsed.sessionId);
      } catch (error) {
        throw asStoreError(error);
      }
      try {
        // 目录里已有任何 generation 就是 duplicate：v2 绝不往 v1 日志上追加。
        if ((await listGenerations(directory)).length > 0) throw new PersistenceError('duplicate', parsed.sessionId);
      } catch (error) {
        throw asStoreError(error);
      }
      let lock: SessionLock;
      try {
        lock = await acquireSessionLock(directory);
      } catch (error) {
        throw asStoreError(error);
      }
      return makeWriter(parsed, directory, Log_GENERATION, 0, false, lock);
    },
    async open(sessionId) {
      let directory: string;
      let generation: number;
      let file: string;
      let loaded: LoadedSessionLog;
      try {
        directory = directoryOf(sessionId);
        const highest = await highestGeneration(directory);
        if (highest === undefined) throw new PersistenceError('not-found', sessionId);
        generation = highest;
        file = sessionFile(directory, generation);
        // v1 日志在这里抛 legacy-format，且发生在抢锁之前——不会把会话留成 locked。
        loaded = await readSessionLogLog(file, options);
      } catch (error) {
        throw asStoreError(error);
      }
      if (loaded.header.sessionId !== sessionId) {
        throw new PersistenceError('io', `session header does not match ${sessionId}`);
      }
      let lock: SessionLock;
      try {
        lock = await acquireSessionLock(directory);
      } catch (error) {
        throw asStoreError(error);
      }
      try {
        const size = (await stat(file)).size;
        if (loaded.validBytes < size) await truncate(file, loaded.validBytes);
      } catch (error) {
        await lock.release().catch(() => undefined);
        throw asStoreError(error);
      }
      return makeWriter(loaded.header, directory, generation, loaded.events.at(-1)?.seq ?? 0, true, lock);
    },
    async list() {
      try {
        return await listSessionSummariesLog(projectDirectory(root, project), {
          ...(options.onWarning === undefined ? {} : { onWarning: options.onWarning }),
        });
      } catch (error) {
        throw asStoreError(error);
      }
    },
    async read(sessionId) {
      try {
        return structuredClone((await loadSession(sessionId)).events);
      } catch (error) {
        throw asStoreError(error);
      }
    },
    async readHeader(sessionId) {
      try {
        const directory = directoryOf(sessionId);
        const generation = await highestGeneration(directory);
        if (generation === undefined) return undefined;
        const loaded = await readSessionLogLog(sessionFile(directory, generation), options);
        return structuredClone(loaded.header);
      } catch (error) {
        throw asStoreError(error);
      }
    },
  };
}
