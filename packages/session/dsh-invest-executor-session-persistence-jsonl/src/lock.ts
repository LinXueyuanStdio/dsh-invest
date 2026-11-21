import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { PersistenceError } from 'dsh-invest-executor-session-persistence';

export interface SessionLock {
  readonly path: string;
  release(): Promise<void>;
}

interface LockRecord {
  token?: unknown;
  pid?: unknown;
  host?: unknown;
}

function duplicate(detail: string): PersistenceError {
  return new PersistenceError('duplicate', detail);
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ESRCH' || code === 'EINVAL') return false;
    return true;
  }
}

async function readRecord(path: string): Promise<LockRecord | undefined> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw duplicate('cannot read session lock');
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return parsed as LockRecord;
  } catch {
    throw duplicate('session lock is not valid JSON');
  }
}

/** 一个 session 目录的独占 lock；stale pid 只在本机回收。 */
export async function acquireSessionLock(directory: string): Promise<SessionLock> {
  await mkdir(directory, { recursive: true });
  const path = join(directory, 'session.lock');
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = randomUUID();
    let handle;
    try {
      handle = await open(path, 'wx');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw duplicate('cannot create session lock');
      }
      const record = await readRecord(path);
      if (record === undefined) continue;
      const pid = record.pid;
      const host = record.host;
      if (host === hostname() && typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0 && !isAlive(pid)) {
        try {
          await unlink(path);
        } catch (unlinkError) {
          if ((unlinkError as NodeJS.ErrnoException).code !== 'ENOENT') throw duplicate('cannot reclaim session lock');
        }
        continue;
      }
      throw duplicate(`session is locked by ${String(host)}:${String(pid)}`);
    }

    try {
      await handle.writeFile(`${JSON.stringify({ token, pid: process.pid, host: hostname(), createdAt: Date.now() })}\n`);
    } catch (error) {
      await handle.close().catch(() => undefined);
      await unlink(path).catch(() => undefined);
      throw duplicate('cannot write session lock');
    }
    await handle.close();
    let released = false;
    return {
      path,
      async release() {
        if (released) return;
        released = true;
        const record = await readRecord(path);
        if (record === undefined || record.token !== token) return;
        try {
          await unlink(path);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw duplicate('cannot release session lock');
        }
      },
    };
  }
  throw duplicate('session lock changed while acquiring');
}
