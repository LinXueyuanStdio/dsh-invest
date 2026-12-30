import { rename } from 'node:fs/promises';
import { platform } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

/** 取 `errno` 码。 */
export function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

// Windows 上读文件的进程可能短暂阻止替换。只重试 rename，不先删除旧文件。
export async function replaceFile(temp: string, target: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await rename(temp, target);
    } catch (error) {
      if (platform() !== 'win32' || attempt >= 5
        || !['EPERM', 'EACCES', 'EBUSY'].includes(errorCode(error) ?? '')) throw error;
      await delay(20 * 2 ** attempt);
    }
  }
}
