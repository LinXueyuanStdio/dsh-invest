import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TradeArchive } from '../../shared/lake/driver.ts';
import type { StreamTrade } from '../../shared/invest/stream.ts';
import type { LakeRouteDeps } from './routes.ts';
import { isPortableSegment, marketDir } from './paths.ts';
import { withSeriesLock } from './serial.ts';
import { writeJsonAtomic } from './instrument.ts';

const DAY = 86_400_000;
type Deps = Pick<LakeRouteDeps, 'root' | 'registry' | 'readOnly' | 'now' | 'cache'>;
type Query = { venue: string; market?: string; ticker: string; from: number; to: number };

function digest(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** 文件是权威。持锁进程才能补缺；同一分片只下载一次，读取也核验整包。 */
async function partition(deps: Deps, driver: TradeArchive, key: {
  venue: string; market: string; symbol: string; day: string;
}) {
  const { venue, market, symbol, day } = key;
  const dir = join(marketDir(deps.root, venue, market), symbol, 'trades');
  const path = join(dir, day + '.zip');
  const meta = path + '.json';
  return withSeriesLock(path, async () => {
    try {
      const info = JSON.parse(await readFile(meta, 'utf8'));
      const bytes = await readFile(path);
      if (info?.venue === venue && info.market === market && info.day === day && info.symbol === symbol
        && info.bytes === bytes.length && digest(bytes) === info.sha256) {
        if (!deps.readOnly()) deps.cache.indexTradeDay(venue, market, symbol, day, bytes.length);
        return bytes;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
    if (deps.readOnly()) throw new Error('行情湖只读，缺少有效逐笔归档 ' + day);
    const part = await driver.download(symbol, day);
    if (!part) return undefined;
    if (digest(part.bytes) !== part.sha256) throw new Error(day + ' 逐笔归档 SHA-256 校验失败');
    await mkdir(dir, { recursive: true });
    const tmp = path + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(tmp, part.bytes, { flag: 'wx', flush: true });
      if (deps.readOnly()) throw new Error('行情湖已失去写锁');
      await rename(tmp, path);
      await writeJsonAtomic(meta, { ...key, sha256: part.sha256, bytes: part.bytes.length });
      deps.cache.indexTradeDay(venue, market, symbol, day, part.bytes.length);
    } finally { await unlink(tmp).catch(() => undefined); }
    return part.bytes;
  });
}

/** [from, to) 按 UTC 日读取。日档与未发布的实时尾段互斥，不混用成交 ID。 */
export async function* tradePages(
  deps: Deps, query: Query, recent: () => Promise<readonly StreamTrade[]>,
): AsyncGenerator<readonly StreamTrade[]> {
  const { venue, ticker, from, to } = query;
  const market = query.market ?? 'spot';
  const driver = deps.registry.get(venue, market)?.trades;
  if (!driver) { yield await recent(); return; }
  const symbol = driver.symbol(ticker);
  if (!isPortableSegment(symbol)) throw new Error('逐笔归档标的无效');
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from >= to) throw new Error('逐笔归档区间无效');
  const today = Math.floor(deps.now() / DAY) * DAY;
  for (let start = Math.floor(from / DAY) * DAY; start < to; start += DAY) {
    const day = new Date(start).toISOString().slice(0, 10);
    const bytes = start < today ? await partition(deps, driver, { venue, market, symbol, day }) : undefined;
    if (!bytes) {
      if (start < today - DAY) throw new Error(symbol + ' 缺少逐笔归档 ' + day);
      const tail = await recent();
      yield tail.filter(t => t.timestamp >= Math.max(from, start) && t.timestamp < to);
      return;
    }
    for await (const page of driver.decode(bytes, start)) {
      if (page.length && page[0]!.timestamp >= to) break;
      const rows = page.filter(t => t.timestamp >= from && t.timestamp < to);
      if (rows.length) yield rows;
    }
  }
}
