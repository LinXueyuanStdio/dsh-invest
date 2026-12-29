import { Readable } from 'node:stream';
import { createInflateRaw } from 'node:zlib';
import type { FetchJson, StreamTrade, TradeArchive } from 'dsh-invest';
import { upstreamTickerOf, SPOT_MARKET, LINEAR_MARKET, INVERSE_MARKET } from '../shared/market.ts';
import { zipEntry, type ArchiveMarket } from './binance-archive.ts';

const markets = {
  spot: { folder: 'spot', market: SPOT_MARKET },
  um: { folder: 'futures/um', market: LINEAR_MARKET },
  cm: { folder: 'futures/cm', market: INVERSE_MARKET },
};

/** Binance Public Data 原始 trades，非 aggTrades。币本位与 K 线一样使用基础币数量。 */
export function tradeArchive(http: FetchJson, kind: ArchiveMarket): TradeArchive {
  const { folder, market } = markets[kind];
  return {
    symbol: ticker => upstreamTickerOf({ ticker, market }),
    async download(symbol, day) {
      if (!/^[\p{L}\d_]+$/u.test(symbol) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('非法归档标的或日期');
      const name = symbol + '-trades-' + day + '.zip';
      const url = 'https://data.binance.vision/data/' + folder + '/daily/trades/' + encodeURIComponent(symbol) + '/' + encodeURIComponent(name);
      const checksum = await http(url + '.CHECKSUM', { binary: true });
      if (checksum.status === 404) return undefined;
      if (checksum.status !== 200 || !checksum.bytes) throw new Error('归档校验文件不可用 HTTP ' + checksum.status);
      const [digest, file] = new TextDecoder().decode(checksum.bytes).trim().split(/\s+/);
      if (!digest || !/^[a-f0-9]{64}$/i.test(digest) || file?.replace(/^\*/, '') !== name) throw new Error('归档校验文件无效');
      const response = await http(url, { binary: true, timeoutMs: 60_000 });
      if (response.status !== 200 || !response.bytes) throw new Error('归档不可用 HTTP ' + response.status);
      return { sha256: digest.toLowerCase(), bytes: response.bytes };
    },
    async *decode(bytes, dayStart) {
      const { method, data } = zipEntry(bytes);
      function* chunks() {
        for (let offset = 0; offset < data.length; offset += 65536) yield data.subarray(offset, offset + 65536);
      }
      const input = Readable.from(chunks(), { objectMode: false });
      const stream = method === 8 ? input.pipe(createInflateRaw()) : input;
      let rest = '';
      let previous = -1;
      let lastId = -1;
      let batch: StreamTrade[] = [];
      function parse(line: string) {
        if (!line || (lastId < 0 && /^id,price,/i.test(line))) return;
        const cells = line.split(',');
        const id = Number(cells[0]);
        const price = Number(cells[1]);
        const amount = Number(cells[kind === 'cm' ? 3 : 2]);
        const rawTime = Number(cells[4]);
        const timestamp = rawTime >= 1e14 ? Math.floor(rawTime / 1000) : rawTime;
        const maker = cells[5]?.toLowerCase();
        if ((kind === 'cm' && (!Number.isSafeInteger(Number(cells[2])) || Number(cells[2]) <= 0)) || cells.length !== (kind === 'spot' ? 7 : 6) || !cells[0] || !Number.isSafeInteger(id) || id <= lastId
          || !Number.isSafeInteger(rawTime) || timestamp < dayStart || timestamp >= dayStart + 86400000
          || timestamp < previous || !(price > 0 && amount > 0 && Number.isFinite(price + amount))
          || (maker !== 'true' && maker !== 'false')) throw new Error('归档逐笔格式、时间或顺序无效，上一笔 ' + lastId);
        previous = timestamp;
        lastId = id;
        batch.push({
          id: String(id), timestamp, price, amount, side: maker === 'true' ? 'sell' : 'buy',
          // COIN-M 的 base_qty 逐笔截到 8 位，K 线是累计后再取精度。
          ...(kind === 'cm' ? { maxAmountShortfall: 1e-8, contracts: Number(cells[2]) } : {}),
        });
      }
      for await (const chunk of stream) {
        const lines = (rest + Buffer.from(chunk).toString('utf8')).split('\n');
        rest = lines.pop()!;
        if (rest.length > 4096) throw new Error('归档逐笔行过长');
        for (const line of lines) {
          parse(line.trim());
          if (batch.length >= 4096) { yield batch; batch = []; }
        }
      }
      parse(rest.trim());
      if (lastId < 0) throw new Error('逐笔归档没有成交');
      if (batch.length) yield batch;
    },
  };
}
