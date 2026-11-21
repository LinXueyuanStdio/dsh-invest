import { existsSync } from 'node:fs';
import { mkdir, open, readFile, readdir, stat, truncate, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  assertEventSequence,
  parseExecutorEvent,
  parseExecutorSessionHeader,
  type ExecutorEvent,
  type ExecutorSessionHeader,
} from 'dsh-invest-executor-session-format';
import {
  PersistenceError,
  type ExecutorSessionPersistence,
  type ExecutorSessionSummary,
  type ExecutorSessionWriter,
} from 'dsh-invest-executor-session-persistence';
import { acquireSessionLock, type SessionLock } from './lock.ts';
import {
  encodePathSegment,
  listGenerations,
  sessionDirectory,
  sessionFile,
  SessionPathError,
} from './paths.ts';
import type { ExecutorSessionWarning, WarningSink } from './types.ts';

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

interface Loaded {
  header: ExecutorSessionHeader;
  events: ExecutorEvent[];
}

async function readSession(file: string): Promise<Loaded> {
  const text = await readFile(file, 'utf8');
  if (text === '' || !text.endsWith('\n')) throw io(`session file ${file} is empty or lacks a final newline`);
  const lines = text.slice(0, -1).split('\n');
  const headerLine = lines[0];
  if (headerLine === undefined) throw io(`session file ${file} has no header`);
  let header: ExecutorSessionHeader;
  try {
    header = parseExecutorSessionHeader(JSON.parse(headerLine) as unknown);
  } catch (error) {
    throw io(`invalid session header in ${file}`, error);
  }
  const events = lines.slice(1).map((line, index) => {
    try {
      return parseExecutorEvent(JSON.parse(line) as unknown);
    } catch (error) {
      throw io(`invalid event at line ${String(index + 2)} in ${file}`, error);
    }
  });
  try {
    assertEventSequence(events);
  } catch (error) {
    throw io(`invalid event sequence in ${file}`, error);
  }
  return { header, events };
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

  function directoryOf(id: string): string {
    return sessionDirectory(root, project, id);
  }

  async function projectDirectory(): Promise<string> {
    const probe = sessionDirectory(root, project, 'probe');
    return dirname(probe);
  }

  async function highestGeneration(directory: string): Promise<number | undefined> {
    const generations = await listGenerations(directory);
    return generations.at(-1);
  }

  async function readById(id: string): Promise<Loaded> {
    const directory = directoryOf(id);
    const generation = await highestGeneration(directory);
    if (generation === undefined) throw new PersistenceError('not-found', id);
    return readSession(sessionFile(directory, generation));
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
      let loaded: Loaded;
      try {
        loaded = await readById(id);
      } catch (error) {
        throw asIo(error);
      }
      let directory: string;
      let generation: number;
      try {
        directory = directoryOf(id);
        const highest = await highestGeneration(directory);
        if (highest === undefined) throw new PersistenceError('not-found', id);
        generation = highest;
      } catch (error) {
        throw asIo(error);
      }
      let lock: SessionLock;
      try {
        lock = await acquireSessionLock(directory);
      } catch (error) {
        throw asIo(error);
      }
      return makeWriter(loaded.header, directory, generation, loaded.events.at(-1)?.seq ?? 0, true, lock);
    },
    async list() {
      let projectDir: string;
      try {
        projectDir = await projectDirectory();
        await mkdir(projectDir, { recursive: true });
      } catch (error) {
        throw asIo(error);
      }
      let entries: string[];
      try {
        entries = await readdir(projectDir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw asIo(error);
      }
      const summaries: ExecutorSessionSummary[] = [];
      for (const entry of entries) {
        const directory = join(projectDir, entry);
        try {
          const generation = await highestGeneration(directory);
          if (generation === undefined) continue;
          const loaded = await readSession(sessionFile(directory, generation));
          summaries.push({
            executorSessionId: loaded.header.executorSessionId,
            createdAt: loaded.header.createdAt,
            lastSeq: loaded.events.at(-1)?.seq ?? 0,
          });
        } catch (error) {
          if (options.onWarning !== undefined) {
            const warning: ExecutorSessionWarning = {
              code: 'unreadable-session',
              file: directory,
              detail: error instanceof Error ? error.message : String(error),
            };
            options.onWarning(warning);
          }
        }
      }
      return summaries.sort((left, right) => left.createdAt - right.createdAt || left.executorSessionId.localeCompare(right.executorSessionId));
    },
    async read(id) {
      try {
        return (await readById(id)).events;
      } catch (error) {
        throw asIo(error);
      }
    },
  };
}
