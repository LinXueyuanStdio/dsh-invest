/**
 * 合约元数据与名录索引。
 *
 * 核心侧只做读写与结构校验：交易所字段的映射在各自的 driver 里（`venues/*`）。
 * `adjustments` v1 只透传、不应用。
 *
 * @module dsh-invest/host/lake/instrument
 */

import { mkdir, open, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { instrumentKeyOf } from './paths.ts';
import type { SeriesKey } from './types.ts';

/** 一次挂牌。 */
export interface InstrumentListing {
  readonly validFrom: number;
  readonly validTo?: number;
}

/** `instrument.json`。 */
export interface InstrumentFile {
  readonly schemaVersion: 1;
  readonly instrumentId: string;
  readonly venue: string;
  readonly marketType: string;
  readonly symbol: string;
  readonly status: string;
  readonly tickSize?: number;
  readonly stepSize?: number;
  readonly minQty?: number;
  readonly minNotional?: number;
  readonly pricePrecision?: number;
  readonly quantityPrecision?: number;
  readonly listedAt?: number;
  readonly listings: readonly InstrumentListing[];
  readonly adjustments?: readonly Record<string, unknown>[];
}

/** 名录缓存。 */
export interface InstrumentIndex {
  readonly fetchedAt: number;
  readonly instruments: readonly InstrumentFile[];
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

  const numbers: Record<string, number | undefined> = {};
  for (const name of ['tickSize', 'stepSize', 'minQty', 'minNotional', 'pricePrecision', 'quantityPrecision', 'listedAt']) {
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

/** 读 `instrument.json`。 */
export async function readInstrument(root: string, key: SeriesKey): Promise<InstrumentFile | undefined> {
  const raw = await readFile(instrumentPath(root, key), 'utf8').catch(() => undefined);
  if (raw === undefined) return undefined;
  try {
    return instrumentFileOf(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

/** 写 `instrument.json`。 */
export async function writeInstrument(root: string, file: InstrumentFile): Promise<void> {
  await writeJsonAtomic(instrumentPath(root, { venue: file.venue, marketType: file.marketType, symbol: file.symbol, kind: 'trade', tf: '5m' }), file);
}

function indexPath(root: string): string {
  return join(root, '_meta', 'instruments.index.json');
}

/** 读名录缓存。 */
export async function readIndex(root: string): Promise<InstrumentIndex | undefined> {
  const raw = await readFile(indexPath(root), 'utf8').catch(() => undefined);
  if (raw === undefined) return undefined;
  try {
    const parsed = JSON.parse(raw) as { fetchedAt?: unknown; instruments?: unknown };
    if (typeof parsed.fetchedAt !== 'number' || !Array.isArray(parsed.instruments)) return undefined;
    const instruments = parsed.instruments.map(instrumentFileOf).filter((item): item is InstrumentFile => item !== undefined);
    return { fetchedAt: parsed.fetchedAt, instruments };
  } catch {
    return undefined;
  }
}

/** 写名录缓存。 */
export async function writeIndex(root: string, index: InstrumentIndex): Promise<void> {
  await writeJsonAtomic(indexPath(root), index);
}
