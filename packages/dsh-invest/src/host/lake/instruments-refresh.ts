/**
 * 名录刷新：`driver.bars.listInstruments()` → 每个标的的 `instrument.json` + 合并索引。
 *
 * 旧 `sync.ts` 是唯一的写入口，它下线时这一条被漏掉了：`writeInstrument` / `writeIndex`
 * 变成零调用者，新湖的 `/lake/markets` 永远是 0 个标的。这里把那段语义补回来，并按
 * 「名录是慢变量」给它一个 6 小时 TTL。
 *
 * 三条边界（照抄旧实现的口径，但不再跟取数循环耦合）：
 * 1. **按 `venue:marketType` 逐市场刷**：同一家交易所的 usdm 与 spot 是两个驱动、两份
 *    配额，不能按 `driver.id` 去重。
 * 2. **索引按 instrumentId 合并**：两个市场各自刷一次，后刷的不能把先刷的整个覆盖掉。
 * 3. **失败只告警、不影响别的市场**：某个交易所不可达不该让整次刷新停摆；TTL 只在
 *    成功刷完一个市场后推进 —— 全失败时下一次调用会立刻重试。
 *
 * @module dsh-invest/host/lake/instruments-refresh
 */

import { readIndex, writeIndex, writeInstrument } from './instrument.ts';
import type { VenueRegistry } from './venues/registry.ts';

/** 名录的 TTL：目录是慢变量，6 小时足够。 */
export const INSTRUMENT_REFRESH_MS = 6 * 3_600_000;

/** 刷新器参数。 */
export interface InstrumentRefresherOptions {
  readonly root: string;
  readonly registry: VenueRegistry;
  readonly now?: () => number;
  readonly warn?: (message: string) => void;
  /** 测试用；缺省 {@link INSTRUMENT_REFRESH_MS}。 */
  readonly ttlMs?: number;
}

/** 刷新结果。 */
export interface RefreshResult {
  /** 本次真的去问上游的市场数。 */
  readonly markets: number;
  /** 写进 `instrument.json` 的标的数。 */
  readonly instruments: number;
}

/** 刷新面。 */
export interface InstrumentRefresher {
  /** 距上次成功刷新不足 TTL 时直接跳过；`force` 时不看 TTL。 */
  maybeRefresh(force?: boolean): Promise<RefreshResult | undefined>;
  /** 上次刷新完成时刻（毫秒）；从未成功过是 `undefined`。 */
  lastRefreshAt(): number | undefined;
}

/**
 * 造一个名录刷新器。
 * @param options - 根、驱动表、时钟与告警出口。
 * @returns 带 TTL 判定的刷新面。
 */
export function createInstrumentRefresher(options: InstrumentRefresherOptions): InstrumentRefresher {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? INSTRUMENT_REFRESH_MS;
  const warn = options.warn ?? ((message: string) => console.warn(message));
  let lastAt: number | undefined;

  return {
    lastRefreshAt() {
      return lastAt;
    },

    async maybeRefresh(force = false) {
      const at = now();
      if (!force && lastAt !== undefined && at - lastAt < ttlMs) return undefined;
      let markets = 0;
      let instruments = 0;
      for (const driver of options.registry.list()) {
        for (const marketType of driver.marketTypes) {
          let files;
          try {
            files = await driver.bars.listInstruments();
          } catch (error) {
            // 一个市场失败不推进任何「已刷新」状态；下一个市场照常试。
            warn(`[lake] ${driver.id} · ${marketType} 名录刷新失败：${error instanceof Error ? error.message : String(error)}`);
            continue;
          }
          markets += 1;
          for (const file of files) {
            try {
              await writeInstrument(options.root, file);
              instruments += 1;
            } catch (error) {
              warn(`[lake] ${file.instrumentId} 的 instrument.json 写不进去：${error instanceof Error ? error.message : String(error)}`);
            }
          }
          // 按 instrumentId 合并：spot/usdm 是两份目录，谁都不能覆盖对方。
          const existing = await readIndex(options.root);
          const merged = new Map((existing?.instruments ?? []).map((file) => [file.instrumentId, file]));
          for (const file of files) merged.set(file.instrumentId, file);
          try {
            await writeIndex(options.root, { fetchedAt: at, instruments: [...merged.values()] });
          } catch (error) {
            warn(`[lake] 名录索引写不进去：${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }
      // 一个市场都没问成时不算刷新成功：下一次调用立刻重试，而不是等满 6 小时。
      if (markets > 0) lastAt = at;
      return { markets, instruments };
    },
  };
}
