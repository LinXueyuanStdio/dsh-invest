/**
 * 标的目录的落盘副本。
 *
 * 为什么单独存一份:永续的 `exchangeInfo` 是**一份** 1.17 MB 的整表(交易所不认
 * `?symbol=`,查任何一个标的的精度都回整张表),而它一天只变几次。进程重启、页面
 * 刷新、换会话之后都重下一遍,是把一天几次的读变成一天几十次 —— 而且慢链路上它
 * 根本下不完(见 `proxy.ts` 的 gzip 注释)。
 *
 * 三条边界:
 *  1. **它永远不是权威**:读失败、坏文件、版本不认都只回 `undefined`,由调用方
 *     决定是重下还是降级;这里不抛。
 *  2. **原子写**(tmp + rename):半个文件在下次启动时会被当成坏文件,等于白丢。
 *  3. **文件名要编码**:venue id 可以带 `:` 与 `/`(`ccxt:binance/perpetual`),
 *     直接拼进路径会跑到别的目录去。
 *
 * @module dsh-invest/host/feed/symbols-cache
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { investDir } from '../paths.ts';
import type { VenueSymbol } from './index.ts';

/** 一份落盘目录的形状。 */
export interface SymbolsDiskEntry {
  /** 这份目录是什么时候从上游读到的。 */
  readonly fetchedAt: number;
  readonly symbols: readonly VenueSymbol[];
}

/** 落盘面。 */
export interface SymbolsDiskCache {
  read(venueId: string): Promise<SymbolsDiskEntry | undefined>;
  write(venueId: string, symbols: readonly VenueSymbol[], at: number): Promise<void>;
  /** 文件路径(诊断/测试用;不创建任何东西)。 */
  pathOf(venueId: string): string;
}

/** 构造参数。 */
export interface SymbolsDiskCacheOptions {
  /** 工作区根;文件落在 `<root>/.dsh/invest/cache/symbols/`。 */
  readonly root: string;
  readonly warn?: (message: string) => void;
}

/**
 * 落盘格式版本。
 *
 * `2` 起保留行级 `market`:它是标的身份的一部分(同一 venue 的现货与永续会共用
 * ticker)。`1` 的文件缺这一轴,读回来会让下一次加自选只能从 ticker 猜市场 ——
 * 所以整份当作没有,让上游重写一次。
 */
const SCHEMA_VERSION = 2;

/**
 * 造一份落盘目录。
 * @param options - 根目录与诊断出口。
 * @returns 落盘面。
 */
export function createSymbolsDiskCache(options: SymbolsDiskCacheOptions): SymbolsDiskCache {
  const warn = options.warn ?? (() => { /* 没有诊断出口时静默 */ });
  const dir = join(investDir(options.root), 'cache', 'symbols');
  const pathOf = (venueId: string): string => join(dir, `${encodeURIComponent(venueId)}.json`);

  return {
    pathOf,
    async read(venueId) {
      const raw = await readFile(pathOf(venueId), 'utf8').catch(() => undefined);
      if (raw === undefined) return undefined;
      try {
        const parsed = JSON.parse(raw) as {
          schemaVersion?: unknown;
          fetchedAt?: unknown;
          symbols?: unknown;
        };
        if (parsed.schemaVersion !== SCHEMA_VERSION) return undefined;
        if (typeof parsed.fetchedAt !== 'number' || !Array.isArray(parsed.symbols)) return undefined;
        const symbols = parsed.symbols.flatMap((row): VenueSymbol[] => {
          if (typeof row !== 'object' || row === null) return [];
          const item = row as Record<string, unknown>;
          if (typeof item['ticker'] !== 'string' || item['ticker'] === '') return [];
          return [{
            ticker: item['ticker'],
            ...(typeof item['market'] === 'string' && item['market'] !== '' ? { market: item['market'] } : {}),
            ...(typeof item['description'] === 'string' ? { description: item['description'] } : {}),
            ...(typeof item['type'] === 'string' ? { type: item['type'] } : {}),
            ...(typeof item['mintick'] === 'number' && Number.isFinite(item['mintick']) ? { mintick: item['mintick'] } : {}),
          }];
        });
        if (symbols.length === 0) return undefined;
        return { fetchedAt: parsed.fetchedAt, symbols };
      } catch {
        warn(`[dsh-invest] 标的目录文件损坏,当作没有:${pathOf(venueId)}`);
        return undefined;
      }
    },
    async write(venueId, symbols, at) {
      if (symbols.length === 0) return;
      const target = pathOf(venueId);
      const tmp = `${target}.tmp`;
      try {
        await mkdir(dir, { recursive: true });
        await writeFile(tmp, `${JSON.stringify({
          schemaVersion: SCHEMA_VERSION,
          venue: venueId,
          fetchedAt: at,
          symbols,
        })}\n`, 'utf8');
        await rename(tmp, target);
      } catch (error) {
        warn(`[dsh-invest] 标的目录落盘失败(不影响读取):${error instanceof Error ? error.message : String(error)}`);
      }
    },
  };
}
