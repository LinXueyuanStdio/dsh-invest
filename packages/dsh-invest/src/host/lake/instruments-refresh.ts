/**
 * 名录刷新：`driver.bars.listInstruments()` → 每个标的的 `instrument.json` + 合并索引。
 *
 * 旧 `sync.ts` 是唯一的写入口，它下线时这一条被漏掉了：`writeInstrument` / `writeIndex`
 * 变成零调用者，新湖的 `/lake/markets` 永远是 0 个标的。这里把那段语义补回来，并按
 * 「名录是慢变量」给它一个 24 小时 TTL（跨进程，见 `INSTRUMENT_REFRESHED_AT_KEY`）。
 *
 * 四条边界（前三条照抄旧实现的口径，第四条是因为 E2E 踩到过）：
 *
 * 1. **按 `venue:marketType` 逐市场刷**：同一家交易所的 linear-usdt 与 spot 是两个驱动、两份
 *    配额，不能按 `driver.id` 去重。
 * 2. **索引按 instrumentId 合并**：两个市场各自刷一次，后刷的不能把先刷的整个覆盖掉。
 *    所以索引只在**所有市场都问完之后**写一次；并发写会互相丢更新。
 * 3. **失败只告警、不影响别的市场**：某个交易所不可达不该让整次刷新停摆；TTL 只在
 *    至少一个市场成功后才推进 —— 全失败时下一次调用会立刻重试。
 * 4. **并发有界、调用可合流**：ccxt 注册 100+ 驱动、每个两种市场就是 200+ 次网络调用。
 *    串行跑要按分钟计，而运行时不能等它（调度器第一拍会被卡住）。所以限制并发数，
 *    并且同一时刻只跑一份：定时器与启动时的调用会合流到同一个 promise。
 *
 * @module dsh-invest/host/lake/instruments-refresh
 */

import { createLogger } from '../../shared/log.ts';
import { writeInstrument } from './instrument.ts';
import type { InstrumentFile } from './instrument.ts';
import type { LakeCache } from './types.ts';
import type { VenueRegistry } from './venues/registry.ts';

/** 没有注入诊断出口时的后备(console)。 */
const fallbackLog = createLogger(undefined, 'dsh-invest/lake/instruments');

/** 名录的 TTL：目录是慢变量，一天足够；与标的落盘副本的 SYMBOLS_DISK_TTL_MS 同一档。 */
export const INSTRUMENT_REFRESH_MS = 24 * 3_600_000;

/**
 * 上次成功刷新的落盘键（`_cache/lake.sqlite` 的 `meta`）。
 *
 * 没有它，TTL 只在进程内成立：桌面端每重启一次，五个市场 × 2500 只标的的目录
 * 就得按 100 行/页重拉一遍（2026-11-27 实测两次各 78 次 `clist`、一秒 22 次）。
 */
export const INSTRUMENT_REFRESHED_AT_KEY = 'instruments.refreshedAt';

/** 同时在途的 `listInstruments()` 上限。 */
const DEFAULT_CONCURRENCY = 4;

/** 刷新器参数。 */
export interface InstrumentRefresherOptions {
  readonly root: string;
  readonly registry: VenueRegistry;
  /**
   * 名录表所在的缓存（`_cache/lake.sqlite`）。
   *
   * 是取值函数而不是实例：缓存由运行时懒开，刷新器在 `apply` 时就建好了。
   * 取不到（缓存打不开）时只写每标的的 `instrument.json`，名录表留待下次。
   */
  readonly cache?: () => LakeCache | undefined;
  readonly now?: () => number;
  readonly warn?: (message: string) => void;
  /** 测试用；缺省 {@link INSTRUMENT_REFRESH_MS}。 */
  readonly ttlMs?: number;
  /** 同时在途的上游调用数；缺省 4。 */
  readonly concurrency?: number;
}

/** 刷新结果。 */
export interface RefreshResult {
  /** 本次真的去问上游、且成功拿回目录的市场数。 */
  readonly markets: number;
  /** 写进 `instrument.json` 的标的数。 */
  readonly instruments: number;
}

/** 刷新面。 */
export interface InstrumentRefresher {
  /** 距上次成功刷新不足 TTL 时直接跳过；`force` 时不看 TTL；已有在途刷新时合流。 */
  maybeRefresh(force?: boolean): Promise<RefreshResult | undefined>;
  /** 上次刷新完成时刻（毫秒）；从未成功过是 `undefined`。 */
  lastRefreshAt(): number | undefined;
}

/**
 * 造一个名录刷新器。
 * @param options - 根、驱动表、时钟与告警出口。
 * @returns 带 TTL 判定与合流的刷新面。
 */
export function createInstrumentRefresher(options: InstrumentRefresherOptions): InstrumentRefresher {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? INSTRUMENT_REFRESH_MS;
  const concurrency = Math.max(1, Math.trunc(options.concurrency ?? DEFAULT_CONCURRENCY));
  const warn = options.warn ?? ((message: string) => fallbackLog.warn(message));
  let lastAt: number | undefined;
  let inFlight: Promise<RefreshResult> | undefined;

  /** 上次成功刷新的时刻：进程内那份优先，否则读缓存里那份。 */
  const lastRefreshTime = (): number | undefined => {
    if (lastAt !== undefined) return lastAt;
    const cache = options.cache?.();
    if (cache === undefined) return undefined;
    try {
      const raw = cache.meta(INSTRUMENT_REFRESHED_AT_KEY);
      if (raw === undefined) return undefined;
      const parsed = Number(raw);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
    } catch {
      return undefined;
    }
  };

  /** 一轮刷新：并发有界地问每个市场，最后合并写一次索引。 */
  async function run(at: number): Promise<RefreshResult> {
    /*
     * 按 `venue:marketType` 去重：驱动表允许同一个交易所被两个驱动声明（spot 一个、
     * perp 一个），重复声明会让同一个目录被并发写两遍 —— 既浪费配额，也会让
     * `instrument.json` 的原子写互相抢临时文件。
     */
    const seen = new Set<string>();
    const tasks = options.registry.list().flatMap((driver) => driver.marketTypes
      .filter((marketType) => {
        const key = `${driver.id}:${marketType}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((marketType) => ({ driver, marketType })));
    let cursor = 0;
    let markets = 0;
    const files: InstrumentFile[] = [];
    /** 每个成功市场的 instrumentId 全集；刷新后据此删掉旧目录里的脏行。 */
    const listedIds = new Map<string, string[]>();
    const worker = async (): Promise<void> => {
      for (;;) {
        const index = cursor;
        cursor += 1;
        const task = tasks[index];
        if (task === undefined) return;
        let listed: readonly InstrumentFile[];
        try {
          listed = await task.driver.bars.listInstruments();
        } catch (error) {
          // 一个市场失败不推进任何「已刷新」状态；别的市场照常试。
          warn(`[lake] ${task.driver.id} · ${task.marketType} 名录刷新失败：${error instanceof Error ? error.message : String(error)}`);
          continue;
        }
        markets += 1;
        listedIds.set(`${task.driver.id}:${task.marketType}`, listed.map((file) => file.instrumentId));
        for (const file of listed) {
          try {
            await writeInstrument(options.root, file);
            files.push(file);
          } catch (error) {
            warn(`[lake] ${file.instrumentId} 的 instrument.json 写不进去：${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, tasks.length)) }, worker));

    // 一个市场都没问成时不算刷新成功：下一次调用立刻重试，而不是等满一天。
    if (markets === 0) return { markets, instruments: 0 };
    /*
     * 名录只写一次：表的主键是 (venue, marketType, symbol)，upsert 天然让 spot/linear-usdt
     * 各占各的行 —— 不需要先读全表再合并（那样每次刷新都要把二十万行读出来）。
     */
    const cache = options.cache?.();
    if (cache === undefined) {
      warn('[lake] 缓存不可用，本次名录只写 instrument.json（表留待缓存可用时再补）');
    } else {
      try {
        cache.replaceInstruments(files, at);
        for (const [key, ids] of listedIds) {
          const separator = key.indexOf(':');
          cache.pruneInstruments(key.slice(0, separator), key.slice(separator + 1), ids);
        }
        // 表写成功才落盘时刻：写失败时下一次启动应当重试，而不是跳过一整天。
        cache.setMeta(INSTRUMENT_REFRESHED_AT_KEY, String(at));
      } catch (error) {
        warn(`[lake] 名录写不进缓存：${error instanceof Error ? error.message : String(error)}`);
      }
    }
    lastAt = at;
    return { markets, instruments: files.length };
  }

  return {
    lastRefreshAt() {
      return lastRefreshTime();
    },

    maybeRefresh(force = false) {
      // 在途的一份优先：启动时的刷新与定时器撞上时不该跑两遍。
      if (inFlight !== undefined) return inFlight;
      const at = now();
      /*
       * 时刻在未来的那份（改过钟）当作没有：否则 `at - last` 恒负，TTL 永远不生效。
       */
      const last = lastRefreshTime();
      if (!force && last !== undefined && last <= at && at - last < ttlMs) return Promise.resolve(undefined);
      const task = run(at).finally(() => {
        if (inFlight === task) inFlight = undefined;
      });
      inFlight = task;
      return task;
    },
  };
}
