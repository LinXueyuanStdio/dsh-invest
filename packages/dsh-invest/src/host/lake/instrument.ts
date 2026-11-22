/**
 * 合约元数据与名录。
 *
 * 核心侧只做读写与结构校验：交易所字段的映射在各自的 driver 里（`venues/*`）。
 * `adjustments` v1 只透传、不应用。
 *
 * 每标的的 `instrument.json` 仍在湖目录里（一个标的一份，驱动按需读）；**名录**
 * （「这个市场有哪些标的」）原先是一份几十 MB 的 `_meta/instruments.index.json`，
 * 现在是 `_cache/lake.sqlite` 的 `instrument` 表 —— 表在缓存里，可删可重建。
 *
 * @module dsh-invest/host/lake/instrument
 */

import { mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { instrumentKeyOf } from './paths.ts';
import type { LakeCache, SeriesKey } from './types.ts';

import type { InstrumentFile, InstrumentListing } from '../../shared/lake/driver.ts';
export type { InstrumentFile, InstrumentListing } from '../../shared/lake/driver.ts';

/** 一个市场的标的数。 */
export interface InstrumentMarketCount {
  readonly venue: string;
  readonly marketType: string;
  readonly count: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalNumber(record: Record<string, unknown>, name: string): number | undefined | null {
  const value = record[name];
  if (value === undefined) return undefined;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** 结构校验；失败返回 `undefined`。 */
export function instrumentFileOf(raw: unknown): InstrumentFile | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw['schemaVersion'] !== 1) return undefined;
  for (const key of ['instrumentId', 'venue', 'marketType', 'symbol', 'status']) {
    if (typeof raw[key] !== 'string' || raw[key] === '') return undefined;
  }
  if (!Array.isArray(raw['listings'])) return undefined;
  const listings: InstrumentListing[] = [];
  for (const item of raw['listings']) {
    if (!isRecord(item) || typeof item['validFrom'] !== 'number') return undefined;
    const validTo = item['validTo'];
    if (validTo !== undefined && typeof validTo !== 'number') return undefined;
    listings.push({ validFrom: item['validFrom'], ...(validTo === undefined ? {} : { validTo }) });
  }
  if (listings.length === 0) return undefined;
  const name = raw['name'];
  if (name !== undefined && (typeof name !== 'string' || name === '')) return undefined;

  const numbers: Record<string, number | undefined> = {};
  for (const name of ['tickSize', 'stepSize', 'minQty', 'minNotional', 'pricePrecision', 'quantityPrecision', 'contractSize', 'listedAt']) {
    const value = optionalNumber(raw, name);
    if (value === null) return undefined;
    if (value !== undefined) numbers[name] = value;
  }

  return {
    schemaVersion: 1,
    instrumentId: raw['instrumentId'] as string,
    venue: raw['venue'] as string,
    marketType: raw['marketType'] as string,
    symbol: raw['symbol'] as string,
    status: raw['status'] as string,
    ...(typeof name === 'string' ? { name } : {}),
    ...numbers,
    listings,
    ...(Array.isArray(raw['adjustments'])
      ? { adjustments: raw['adjustments'].filter(isRecord) as Record<string, unknown>[] }
      : {}),
  };
}

function instrumentPath(root: string, key: SeriesKey): string {
  instrumentKeyOf(key);
  return join(root, key.venue, key.marketType, key.symbol, 'instrument.json');
}

/**
 * 写一份 JSON：`.tmp` + fsync + rename（读者永远看不到半份）。
 *
 * 临时名带进程号 + 自增序号：名录刷新是并发的，两个市场若指向同一个 instrument 路径
 * （同一交易所被两个驱动重复声明），共用一个 `.tmp` 会让先 rename 的那个把后一个的
 * 源文件拿走，后一个就报 ENOENT。唯一的临时名让 rename 退化成「后写覆盖先写」。
 */
let tmpSeq = 0;
export async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  tmpSeq += 1;
  const tmp = `${path}.${process.pid}.${tmpSeq}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  const handle = await open(tmp, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(tmp, path);
}

/** 解析一份 `instrument.json`；坏文件按没有处理。 */
function parseInstrument(raw: string | undefined): InstrumentFile | undefined {
  if (raw === undefined) return undefined;
  try {
    return instrumentFileOf(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

/**
 * 读 `instrument.json`。
 *
 * 精确键直接按路径读；粗键（`future-usdt`）读不到直接文件时，回退到名录表里找
 * venue/symbol 相同且 `marketTypeMatches` 的精确文件 —— 为写精确键的驱动留回退；
 * ccxt 当前仍写粗键，所以这条回退暂时不会命中。
 *
 * `cache` 缺席（缓存打不开）时只剩直接读：回退只是锦上添花，不该让它把直接读也拖垮。
 */
export async function readInstrument(
  root: string,
  cache: Pick<LakeCache, 'findInstrument'> | undefined,
  key: SeriesKey,
): Promise<InstrumentFile | undefined> {
  const direct = parseInstrument(await readFile(instrumentPath(root, key), 'utf8').catch(() => undefined));
  if (direct !== undefined) return direct;
  if (cache === undefined) return undefined;

  const match = cache.findInstrument(key.venue, key.symbol, key.marketType);
  if (match === undefined || match.marketType === key.marketType) return undefined;
  return parseInstrument(await readFile(instrumentPath(root, { ...key, marketType: match.marketType }), 'utf8')
    .catch(() => undefined));
}

/** 写 `instrument.json`。 */
export async function writeInstrument(root: string, file: InstrumentFile): Promise<void> {
  await writeJsonAtomic(instrumentPath(root, { venue: file.venue, marketType: file.marketType, symbol: file.symbol, kind: 'trade', tf: '5m' }), file);
}

/** 旧名录索引的位置（只剩迁移意义：新湖直接写 `_cache/lake.sqlite` 的 `instrument` 表）。 */
export function legacyIndexPath(root: string): string {
  return join(root, '_meta', 'instruments.index.json');
}

/**
 * 把旧 `_meta/instruments.index.json` 灌进 SQLite 的 `instrument` 表。
 *
 * 74 MB / 二十万标的的文件在真实湖上是常态，而拆表之后它没有第二个读者，所以迁移
 * 是「一次性」的：灌完就把文件改名成 `.migrated` 留在原地（不删，用户可能想看），
 * 下一次启动看到 `.migrated` 就跳过。灌失败时**文件原样保留**，下次再试 —— 这一条
 * 与 `migrate.ts` 的订阅迁移同口径。
 *
 * @returns 本次是否真的迁了（没有旧文件、或已经迁过时为 `false`）。
 */
export async function migrateLegacyIndex(
  root: string,
  cache: Pick<LakeCache, 'replaceInstruments' | 'instrumentCount'>,
  warn?: (message: string) => void,
): Promise<boolean> {
  const path = legacyIndexPath(root);
  const raw = await readFile(path, 'utf8').catch(() => undefined);
  if (raw === undefined) return false;
  // 表里已经有名录时不再灌：多半是上一次灌到一半崩了，重灌会把「刷新写进去的新标的」
  // 用旧快照盖掉。旧文件留着，等人工处理。
  if (cache.instrumentCount() > 0) {
    warn?.('[lake] 名录表非空，跳过旧 instruments.index.json 的迁移（文件保留）');
    return false;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    warn?.(`[lake] 旧名录索引解析失败，跳过迁移（文件保留）：${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
  const record = parsed as { fetchedAt?: unknown; instruments?: unknown } | null;
  if (record === null || typeof record !== 'object'
    || typeof record.fetchedAt !== 'number' || !Array.isArray(record.instruments)) {
    warn?.('[lake] 旧名录索引结构不合法，跳过迁移（文件保留）');
    return false;
  }
  const instruments = record.instruments
    .map(instrumentFileOf)
    .filter((item): item is InstrumentFile => item !== undefined);
  try {
    cache.replaceInstruments(instruments, record.fetchedAt);
    /*
     * 回读校验后再删：表里至少要有这么多行，否则宁可让这份 74 MB 的旧索引继续占着，
     * 也不要「文件删了、表却是空的」。
     */
    if (cache.instrumentCount() < instruments.length) {
      warn?.(`[lake] 旧名录索引写入后行数不符（${cache.instrumentCount()} < ${instruments.length}），保留源文件`);
      return false;
    }
    await unlink(path).catch((error: unknown) => {
      warn?.(`[lake] 旧名录索引迁移成功但删不掉（不影响使用）：${error instanceof Error ? error.message : String(error)}`);
    });
  } catch (error) {
    warn?.(`[lake] 旧名录索引写库失败（文件保留）：${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
  return true;
}

/**
 * 名录状态是否「现在还能交易」。
 *
 * 各家词不同（binance `TRADING`、sse/szse `active`），语义只有两类；BREAK/退市/
 * UNKNOWN 都不该进下载清单 —— 取数会对它们回 400。
 * @param status - `instrument.status`。
 * @returns 可交易为 true。
 */
export function isTradableStatus(status: string): boolean {
  const normalized = status.trim().toLowerCase();
  return normalized === 'trading' || normalized === 'active';
}
