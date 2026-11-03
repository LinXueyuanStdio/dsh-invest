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
import { DEFAULT_SCOPE, readScope, writeScope, type ScopeFile } from './scope.ts';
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

/** 旧默认值(2026-11 之前)的那唯一一条订阅。 */
const LEGACY_DEFAULT_ENTRY = {
  venue: 'binance',
  marketType: 'usdm',
  symbols: '*',
  kinds: ['trade'],
  tf: ['5m', '1h'],
  since: '-90d',
} as const;

/**
 * 这份订阅是不是「旧默认值,而且一条都没被用户改过」。
 * @param scope - 读到的订阅文件。
 * @returns 恰好是那条旧默认值时 true。
 */
function isLegacyDefaultScope(scope: ScopeFile): boolean {
  if (scope.subscriptions.length !== 1) return false;
  const only = scope.subscriptions[0]!;
  return only.auto !== true
    && only.venue === LEGACY_DEFAULT_ENTRY.venue
    && only.marketType === LEGACY_DEFAULT_ENTRY.marketType
    && only.symbols === '*'
    && only.since === LEGACY_DEFAULT_ENTRY.since
    && only.order === undefined
    && only.kinds.length === 1 && only.kinds[0] === 'trade'
    && only.tf.length === 2 && only.tf[0] === '5m' && only.tf[1] === '1h';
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

  /*
   * 一次性迁移:2026-11 之前 `DEFAULT_SCOPE` 是「binance/usdm 全市场 × 5m + 1h」,
   * `ensureLake` 把它写进了每个用户的 `~/.dsh/invest/lake`。那份文件现在看起来
   * 与「用户亲手写的」一模一样,而它正是把链路占满的那 1000 条常驻序列。
   *
   * 判据从严:**整份订阅正好等于那条旧默认值**才清空;用户只要加过/改过任何一条,
   * 就一个字都不动(见文件头「已存在的文件一律不改」)。
   */
  const current = await readScope(root);
  if (isLegacyDefaultScope(current)) {
    await writeScope(root, { version: 1, revision: current.revision, subscriptions: [] });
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
