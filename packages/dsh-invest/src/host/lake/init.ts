/**
 * 自举：建目录、写默认订阅与 schemas，幂等。
 *
 * 不预建任何 venue/symbol 目录（按需创建）；已存在的文件**一律不改**——
 * 用户改过的订阅不能被一次重启覆盖。
 *
 * @module dsh-invest/host/lake/init
 */

import { access, mkdir, open, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_SCOPE, readScope, type ScopeFile } from './scope.ts';
import { columnsFor, DATA_KINDS, LAKE_SCHEMA_VERSION } from './types.ts';

async function exists(path: string): Promise<boolean> {
  return access(path).then(() => true, () => false);
}

async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  const handle = await open(tmp, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
  const { rename } = await import('node:fs/promises');
  await rename(tmp, path);
}

/**
 * 确保湖的最小结构存在。
 * @returns `created` 表示这次是否新建了订阅文件。
 */
export async function ensureLake(root: string): Promise<{ created: boolean; scope: ScopeFile }> {
  await mkdir(join(root, '_meta'), { recursive: true });
  await mkdir(join(root, '_cache'), { recursive: true });

  const scopePath = join(root, '_meta', 'subscriptions.json');
  let created = false;
  if (!(await exists(scopePath))) {
    await writeJsonAtomic(scopePath, DEFAULT_SCOPE);
    created = true;
  }

  const schemasPath = join(root, '_meta', 'schemas.json');
  if (!(await exists(schemasPath))) {
    await writeJsonAtomic(schemasPath, {
      schemaVersion: LAKE_SCHEMA_VERSION,
      kinds: Object.fromEntries(DATA_KINDS.map((kind) => [kind, columnsFor(kind)])),
    });
  }

  return { created, scope: await readScope(root) };
}
