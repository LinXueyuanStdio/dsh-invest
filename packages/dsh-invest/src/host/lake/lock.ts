/**
 * 写锁：同一湖根只允许一个写者。
 *
 * 锁文件内容是 `{pid, at}`；`EEXIST` 时检查 pid 是否还活着（`kill(pid, 0)` 抛
 * `ESRCH` 即陈旧），陈旧锁删掉重试一次。抢不到返回 `undefined`，调用方进入只读模式。
 *
 * @module dsh-invest/host/lake/lock
 */

import { open, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';

/** 一把已持有的写锁。 */
export interface WriterLock {
  readonly pid: number;
  release(): Promise<void>;
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/** 本进程当前持有的锁路径：同 pid 但不在这个集合里的锁，是上一个进程的遗留。 */
const held = new Set<string>();

function lockPath(root: string): string {
  return join(root, '.writer.lock');
}

/**
 * 抢写锁。
 * @returns 抢到返回句柄；已有活着的写者返回 `undefined`。
 */
export async function acquireWriterLock(root: string, now: () => number = Date.now): Promise<WriterLock | undefined> {
  const path = lockPath(root);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(path, 'wx');
      const pid = process.pid;
      held.add(path);
      await handle.writeFile(JSON.stringify({ pid, at: now() }), 'utf8');
      await handle.close();
      return {
        pid,
        async release(): Promise<void> {
          const raw = await readFile(path, 'utf8').catch(() => undefined);
          if (raw === undefined) return;
          try {
            if ((JSON.parse(raw) as { pid?: number }).pid !== pid) return;
          } catch {
            return;
          }
          await unlink(path).catch(() => undefined);
          held.delete(path);
        },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const raw = await readFile(path, 'utf8').catch(() => undefined);
      let holder: number | undefined;
      if (raw !== undefined) {
        try {
          holder = (JSON.parse(raw) as { pid?: number }).pid;
        } catch {
          holder = undefined;
        }
      }
      const sameProcessButNotHeld = holder === process.pid && !held.has(path);
      if (holder === undefined || !pidAlive(holder) || sameProcessButNotHeld) {
        await unlink(path).catch(() => undefined);
        continue;
      }
      return undefined;
    }
  }
  return undefined;
}
