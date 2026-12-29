/**
 * Pine 的 AVAX 合约用例重放 2025-01-15 至 16 的 Binance Public Data。
 * K 线和资金费来自独立于逐笔文件的官方归档。资金费 CSV 不带结算标记价，
 * 夹具取结算分钟的标记开盘价。合约规格也固定在用例中，不依赖今天的交易规则。
 */
import { unzipSingle } from '../../integrations/dsh-invest-provider-binance/src/host/binance-archive.ts';

const cache = new Map();
const upstream = globalThis.fetch;
const start = Date.UTC(2025, 0, 15);
const end = Date.UTC(2025, 0, 17);

async function csv(path) {
  const response = await upstream('https://data.binance.vision/data/futures/' + path + '.zip', {
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(path + ' HTTP ' + response.status);
  const text = new TextDecoder().decode(unzipSingle(new Uint8Array(await response.arrayBuffer())));
  return text.trim().split(/\r?\n/).slice(1).map(line => line.split(','));
}

async function load(kind, symbol, type) {
  if (type === 'fundingRate') {
    const rows = await csv(kind + '/monthly/fundingRate/' + symbol + '/' + symbol + '-fundingRate-2025-01');
    const marks = await archive(kind, symbol, 'markPriceKlines');
    return rows.filter(([time]) => Number(time) >= start && Number(time) < end)
      .map(([time, , fundingRate]) => ({
        symbol, fundingTime: Number(time), fundingRate,
        markPrice: marks[Math.floor((Number(time) - start) / 60_000)][1],
      }));
  }
  const rows = (await Promise.all([15, 16].map(day =>
    csv(kind + '/daily/' + type + '/' + symbol + '/1m/' + symbol + '-1m-2025-01-' + day)))).flat();
  if (rows.length !== 2880 || rows.some((row, i) => Number(row[0]) !== start + i * 60_000 || row.length !== 12)) {
    throw new Error('不完整的 Binance 1m 归档 ' + symbol + ' ' + type);
  }
  return rows.map(row => row.map((value, i) => [0, 6, 8].includes(i) ? Number(value) : value));
}

function archive(kind, symbol, type) {
  const key = symbol + '/' + type;
  if (!cache.has(key)) cache.set(key, load(kind, symbol, type).catch(error => {
    cache.delete(key);
    throw error;
  }));
  return cache.get(key);
}

function spec(symbol, inverse) {
  const lot = inverse ? '1' : '0.01';
  return {
    symbol, pair: symbol.replace('_PERP', ''), baseAsset: 'AVAX', quoteAsset: inverse ? 'USD' : 'USDT',
    marginAsset: inverse ? 'AVAX' : 'USDT', contractSize: inverse ? 10 : 1, contractType: 'PERPETUAL',
    status: 'TRADING', contractStatus: 'TRADING', pricePrecision: 3, quantityPrecision: inverse ? 0 : 2,
    filters: [
      { filterType: 'PRICE_FILTER', tickSize: '0.001' },
      { filterType: 'LOT_SIZE', minQty: lot, stepSize: lot, maxQty: '1000000' },
    ],
  };
}

/** 只在隔离的图表宿主中接管指定的公开 GET。逐笔下载、现货与其他请求仍走原网络。 */
export async function pineFetch(input, init) {
  const url = new URL(input.url ?? input);
  const inverse = url.origin === 'https://dapi.binance.com';
  const symbol = inverse ? 'AVAXUSD_PERP' : 'AVAXUSDT';
  const params = url.searchParams;
  const type = url.pathname.split('/').at(-1);
  if ((!inverse && url.origin !== 'https://fapi.binance.com') ||
      url.pathname !== (inverse ? '/dapi/v1/' : '/fapi/v1/') + type ||
      (init?.method ?? input.method ?? 'GET') !== 'GET' ||
      (params.has('symbol') && params.get('symbol') !== symbol)) return upstream(input, init);
  if (type === 'exchangeInfo') return Response.json({ symbols: [spec(symbol, inverse)] });
  if (params.get('symbol') !== symbol || !['fundingRate', 'klines', 'markPriceKlines'].includes(type)
    || (type !== 'fundingRate' && params.get('interval') !== '1m')) return upstream(input, init);
  const rows = await archive(inverse ? 'cm' : 'um', symbol, type);
  const from = Number(params.get('startTime'));
  const to = Number(params.get('endTime')) || Infinity;
  const limit = Number(params.get('limit')) || 500;
  // 编辑器启动时先请求当前窗口。仅图表预览平移时间，历史回测仍使用原始时间戳。
  if (type === 'klines' && from >= end) {
    const minute = 60_000;
    const offset = Math.floor(Math.min(to, Date.now()) / minute) * minute - end + minute;
    return Response.json(rows.slice(-limit).map(row => row.map((value, i) => i === 0 || i === 6 ? value + offset : value)));
  }
  const selected = rows.filter(row => {
    const time = row.fundingTime ?? row[0];
    return time >= from && time <= to;
  });
  return Response.json(from ? selected.slice(0, limit) : selected.slice(-limit));
}
