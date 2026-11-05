/**
 * 旧同步路径的迁移：`subscriptions.json` → follow Intent，`backfill.queue.json` → 丢弃。
 *
 * 两个文件都**不再有读者**：旧 syncer（`sync.ts`）下线后，订阅文件与持久回填队列
 * 只剩迁移意义。所以迁移的判据不是「版本号」，而是「盘上还有没有这份旧数据」。
 *
 * 四条边界：
 *  1. **先成功、后移除**。Intent 全部写成功、且没有任何条目被跳过，才把订阅文件改名成
 *     `*.migrated`；中途失败/有跳过时文件原样留着，下一次启动重试。改名是原子的，所以
 *     不存在「迁移了一半、源文件却没了」的窗口。
 *  2. **幂等靠 requestId**，不靠「有没有 Intent」：用户后来自己建的 Intent 与迁移无关，
 *     一律跳过它们。迁移给每条订阅打的 requestId 是**内容指纹**（`migrate:<sha1>`），
 *     文件重排/插入不会错位，重跑时命中即跳过。
 *  3. **`auto: true` 的条目不迁**。那是旧「读即订阅」实现留下的派生条目（模块已删）,
 *     十分钟没读就会退；把它变成永久 follow Intent 等于把一次读变成常驻采集。
 *  4. **坏条目只告警、不猜测**。`since` 解析不出来就跳过这条并 warn —— 编一个 `-90d`
 *     会把用户「想补多久」变成我们替他决定。
 *
 * @module dsh-invest/host/lake/migrate
 */

import { createHash } from 'node:crypto';
import { readFile, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createIntent, readIntents, type Intent } from './intents.ts';
import { sinceToMs, validateScope, type ScopeEntry } from './scope.ts';

/** 迁移出来的 Intent 用这个前缀作为 requestId，重跑时据此跳过。 */
export const MIGRATE_REQUEST_PREFIX = 'migrate:';

/**
 * 一条订阅的内容指纹。
 *
 * 用它而不是「第几条」：后者一遇到文件重排/中间插一条就会把没迁过的条目标成已迁过
 * （或反过来给同一条建两条 Intent）。内容相同 = 同一条订阅，重跑天然幂等。
 */
function entryFingerprint(entry: ScopeEntry): string {
  const canonical = JSON.stringify([
    entry.venue,
    entry.marketType,
    entry.symbols === '*' ? '*' : [...entry.symbols],
    [...entry.kinds],
    [...entry.tf],
    entry.since,
  ]);
  return createHash('sha1').update(canonical).digest('hex').slice(0, 24);
}

/** 订阅文件与它的迁移后名字；导出给测试与诊断用。 */
export function subscriptionsPath(root: string): string {
  return join(root, '_meta', 'subscriptions.json');
}

/** 迁移后的订阅文件（保留原名 + `.migrated`，不再被任何代码读取）。 */
export function migratedSubscriptionsPath(root: string): string {
  return `${subscriptionsPath(root)}.migrated`;
}

/** 旧 syncer 的持久回填队列。 */
export function legacyQueuePath(root: string): string {
  return join(root, '_meta', 'backfill.queue.json');
}

/**
 * 迁移结果。
 *
 * `migrated=true` 表示**源文件已被归档**（改名为 `.migrated`）：没有文件可处理、或还有
 * 条目没迁成功时都是 `false` —— 后者意味着下一次启动要再来一遍（幂等，不会重复建）。
 */
export interface MigrateResult {
  readonly intents: readonly Intent[];
  readonly migrated: boolean;
}

/**
 * `subscriptions.json` → 一条 follow Intent / 一条订阅。
 *
 * `selector`：`*` 保留成 `{kind:'all', frozen:false}`（follow 每轮重新解析目录）；
 * 显式清单落成 `{kind:'list', frozen:false}` —— 标的清单是用户写死的，但 follow
 * 的 `frozen` 语义是「不是一次性快照」，与清单是否具体无关。
 *
 * @param root - 湖根。
 * @param now - 迁移时刻（`since` 的相对写法按它折算）。
 * @param warn - 坏条目的告警出口。
 * @returns 本次真正创建的 Intent；已有的话不重复创建。
 */
export async function migrateSubscriptions(
  root: string,
  now: number,
  warn?: (message: string) => void,
): Promise<MigrateResult> {
  let raw: string;
  try {
    raw = await readFile(subscriptionsPath(root), 'utf8');
  } catch {
    // 没有旧订阅文件：已经迁过（改名为 .migrated）或从来就没有。
    return { intents: [], migrated: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // 坏文件不删：留着让用户/修复工具看得见，下一次启动还会再试。
    warn?.('[lake] 订阅文件解析失败，跳过迁移（文件原样保留）');
    return { intents: [], migrated: false };
  }
  const scope = validateScope(parsed);
  if (scope === undefined) {
    warn?.('[lake] 订阅文件结构不合法，跳过迁移（文件原样保留）');
    return { intents: [], migrated: false };
  }

  const existing = await readIntents(root);
  const migratedRequestIds = new Set(
    existing.intents
      .map((intent) => intent.requestId)
      .filter((requestId): requestId is string => requestId !== undefined && requestId.startsWith(MIGRATE_REQUEST_PREFIX)),
  );

  const created: Intent[] = [];
  let skipped = 0;
  for (const entry of scope.subscriptions) {
    // `auto: true` 是派生条目：不迁，也不算「没迁成功」。
    if (entry.auto === true) continue;
    const requestId = `${MIGRATE_REQUEST_PREFIX}${entryFingerprint(entry)}`;
    if (migratedRequestIds.has(requestId)) continue;
    const input = intentInputOf(entry, now);
    if (input === undefined) {
      /*
       * `since` 解析不出来：**不归档源文件**。归档会让这条订阅永久消失（下一次启动
       * 既没有源文件、也没有 Intent），而它可能只是手写格式错了一个字符。留着文件，
       * 每次启动重试并告警；已经迁好的条目靠指纹幂等，不会重复。
       */
      skipped += 1;
      warn?.(`[lake] 订阅 ${entry.venue}/${entry.marketType} 的 since 无法解析（${entry.since}），本次不归档订阅文件`);
      continue;
    }
    const result = await createIntent(root, { ...input, requestId }, now);
    created.push(result.intent);
  }

  if (skipped > 0) return { intents: created, migrated: false };

  /*
   * 全部迁成功才归档（空订阅/只有 auto 条目的文件也归档：留着它只会让「到底迁没迁过」
   * 每次启动都重新解析，而旧 PUT /subscriptions 已下线，没人会再写它）。
   */
  const renamed = await rename(subscriptionsPath(root), migratedSubscriptionsPath(root)).then(
    () => true,
    (error: unknown) => {
      warn?.(`[lake] 订阅文件改名失败（Intent 已写好）：${error instanceof Error ? error.message : String(error)}`);
      return false;
    },
  );
  return { intents: created, migrated: renamed };
}

/**
 * 丢弃旧 syncer 的持久回填队列。
 *
 * 队列里存的是「已排但还没做」的工作项，Intent 调度器会从覆盖事实重新算出同样的
 * 窗口，所以丢弃它不会让任何**已下载的数据**丢失；丢的只是那一份排队的中间状态。
 */
export async function migrateLegacyQueue(
  root: string,
  warn?: (message: string) => void,
): Promise<{ removed: boolean }> {
  const path = legacyQueuePath(root);
  // 上次写到一半留下的临时文件同样没人读：一并清掉，别让 `.tmp` 永远躺在 _meta 里。
  await unlink(`${path}.tmp`).catch(() => undefined);
  try {
    const raw = await readFile(path, 'utf8');
    let count = 0;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) count = parsed.length;
    } catch {
      // 坏文件也照删：它已经没有读者了。
    }
    await unlink(path);
    warn?.(`[lake] 旧回填队列已丢弃（${count} 条排队工作；没做完的窗口会由 Intent 调度器按覆盖重新算出）`);
    return { removed: true };
  } catch {
    return { removed: false };
  }
}

function intentInputOf(
  entry: ScopeEntry,
  now: number,
): Omit<Intent, 'id' | 'createdAt' | 'requestId'> | undefined {
  const from = sinceToMs(entry.since, now);
  if (from === undefined) return undefined;
  return {
    venue: entry.venue,
    marketType: entry.marketType,
    target: { kind: 'follow', from },
    selector: entry.symbols === '*'
      ? { kind: 'all', symbols: [], frozen: false }
      : { kind: 'list', symbols: [...entry.symbols], frozen: false },
    kinds: [...entry.kinds],
    tfs: [...entry.tf],
  };
}
