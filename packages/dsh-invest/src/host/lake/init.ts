/**
 * 自举：建目录、迁移旧状态、写 schemas，幂等。
 *
 * **不再创建 `subscriptions.json`**：旧订阅已迁移成 follow Intent
 * （`migrate.ts`），再写一份空文件只会让下次启动再迁一次、再归档一次。
 * 这里只保留「旧默认订阅一次性清空」这一条历史修复。
 *
 * 不预建任何 venue/symbol 目录（按需创建）；已存在的文件**一律不改**——
 * 用户改过的订阅不能被一次重启覆盖。
 *
 * @module dsh-invest/host/lake/init
 */

import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { legacyObjectPath, migrateLegacyState } from './migrate-state.ts';
import { readScope, writeScope, type ScopeFile } from './scope.ts';
import { stateDbFor } from './state.ts';
import { columnsFor, DATA_KINDS, LAKE_SCHEMA_VERSION } from './types.ts';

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
 * @returns 当前订阅（可能不存在：旧订阅文件第一次启动时会被迁移归档）。
 */
/**
 * @param options.migrate - 是否跑旧 `_meta/*.json` 迁移。缺省 `true`。
 *   运行时会先用 `false` 建目录（那一步在拿到写锁**之前**），拿到锁之后再来一次 ——
 *   迁移会删用户的旧文件，只读实例不该做。
 */
export async function ensureLake(
  root: string,
  warn?: (message: string) => void,
  options: { readonly migrate?: boolean } = {},
): Promise<{ scope: ScopeFile }> {
  await mkdir(join(root, '_meta'), { recursive: true });
  await mkdir(join(root, '_cache'), { recursive: true });
  await mkdir(join(root, '_state'), { recursive: true });
  if (options.migrate !== false) {
    /*
     * 先把旧 `_meta/*.json` 搬进 `_state/invest.sqlite`，再决定要不要写 schemas ——
     * 反过来的话，ensureLake 会先写一份空的 schemas 行，迁移看到「键已有值」就把用户
     * 那份旧文件直接归档，等于丢掉它。
     */
    await migrateLegacyState(root, warn);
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

  const state = stateDbFor(root);
  /*
   * 旧 `schemas.json` 还在盘上时别写空行：这一次可能是「只建目录、不迁移」的那一遍，
   * 写了之后迁移会把用户那份当成「已经迁过」删掉。
   */
  const legacySchemas = existsSync(legacyObjectPath(root, 'schemas.json'));
  if (!legacySchemas && state.read('schemas') === undefined) {
    state.write('schemas', `${JSON.stringify({
      schemaVersion: LAKE_SCHEMA_VERSION,
      kinds: Object.fromEntries(DATA_KINDS.map((kind) => [kind, columnsFor(kind)])),
    }, null, 2)}\n`);
  }

  return { scope: await readScope(root) };
}
