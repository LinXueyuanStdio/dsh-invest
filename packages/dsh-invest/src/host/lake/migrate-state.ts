/**
 * `_meta/*.json` → `_state/invest.sqlite` 的一次性迁移。
 *
 * 迁移的判据不是版本号，而是「盘上还有没有这份旧数据」。五份小 JSON 是**原样**搬进
 * `object` 表的：它们的形状校验（`intents.ts` 的 `fileProblem`、`settlements.ts` 的
 * first-wins……）留在各自的模块里，迁移不参与判断 —— 一份坏文件搬进去之后照样在第一次
 * 读时抛它原来那个错误，而不是在这里被悄悄修成空。
 *
 * 三条边界（与 `migrate.ts` 的订阅迁移同口径）：
 *
 * 1. **先成功、后移除，且移除前回读校验**。值写进库之后**把它读回来逐字比对**，一致
 *    才删源文件；失败时源文件原样留着，下一次启动再试。`rename → .migrated` 那条老路子
 *    在这里行不通：`instruments.index.json` 一份就 74 MB，真按 `.migrated` 留下来，
 *    用户的 `_meta` 会一直替一份已经入库的缓存付两份磁盘。
 * 2. **幂等靠「那一行在不在」**，不靠文件在不在。文件还在但行已经有了（上次删除失败），
 *    直接删掉文件，不覆盖库里的新数据。
 * 3. **attempt 日志单独走**（`migrateLegacyAttempts`）：它是 append-only 的行，不是
 *    JSON 信封，`_meta/attempts.jsonl` 里还可能带着崩溃留下的半行。
 *
 * @module dsh-invest/host/lake/migrate-state
 */

import { readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { migrateLegacyAttempts, migrateLegacyErrorAttempts } from './attempts.ts';
import { LEGACY_OBJECT_FILES, stateDbFor } from './state.ts';

/** 一份旧文件的位置（导出给测试与诊断）。 */
export function legacyObjectPath(root: string, file: string): string {
  return join(root, '_meta', file);
}

/**
 * 迁一份旧 JSON 信封。
 *
 * @returns 这个键最终是不是有值（迁成功、本来就有、或根本没有旧文件都算成功）。
 */
async function migrateObject(
  root: string,
  key: string,
  file: string,
  warn?: (message: string) => void,
): Promise<void> {
  const db = stateDbFor(root);
  const path = legacyObjectPath(root, file);
  const raw = await readFile(path, 'utf8').catch((error: unknown) => {
    const code = (error as { code?: unknown }).code;
    if (code === 'ENOENT') return undefined;
    warn?.(`[lake] 旧 ${file} 读不出来，跳过迁移（文件保留）：${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  if (raw === undefined) return;
  if (raw === null) return;
  if (db.read(key) === undefined) {
    db.write(key, raw);
    // 回读校验：刚写进去的字节必须与源文件逐字相同，否则宁可留着文件报错。
    if (db.read(key) !== raw) {
      warn?.(`[lake] 旧 ${file} 写入后回读不一致，保留源文件`);
      return;
    }
  }
  await unlink(path).catch((error: unknown) => {
    warn?.(`[lake] 旧 ${file} 迁移成功但删不掉（不影响使用）：${error instanceof Error ? error.message : String(error)}`);
  });
}

/**
 * 迁移全部旧状态文件。
 *
 * 失败只告警、不阻断启动：启动路径上的一次迁移失败不该让整个湖起不来，而文件都还在
 * 盘上，下一次启动会再试。
 */
export async function migrateLegacyState(root: string, warn?: (message: string) => void): Promise<void> {
  for (const [key, file] of Object.entries(LEGACY_OBJECT_FILES)) {
    try {
      await migrateObject(root, key, file, warn);
    } catch (error) {
      warn?.(`[lake] 旧 ${file} 迁移失败（文件保留）：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  try {
    await migrateLegacyAttempts(root, warn);
  } catch (error) {
    warn?.(`[lake] 旧尝试日志迁移失败（文件保留）：${error instanceof Error ? error.message : String(error)}`);
  }
  /*
   * `outcome:'error'` 曾经被当作永久封条；它把限流、超时、过期目录都写成了不可重试的
   * 事实。现在 error 只进日志，启动时清一次历史行。没有库时不建库（只读实例不写）。
   */
  try {
    const { purged, converted } = await migrateLegacyErrorAttempts(root);
    if (purged > 0 || converted > 0) {
      warn?.(`[lake] 历史 error 尝试：清掉 ${purged} 条暂时性失败，${converted} 条转换为 empty×3（error 只进日志）`);
    }
  } catch (error) {
    warn?.(`[lake] 迁移历史 error 尝试失败（下次启动再试）：${error instanceof Error ? error.message : String(error)}`);
  }
}
