/**
 * 确定性的本地行情源 —— E2E 的“真实 provider”替身。
 *
 * 走的是与生产完全相同的路径：设置把 `binance` 的 baseUrl 指到这里 → 核心
 * HostFeed → `/api/v3/klines` → 自选行情源。这样 CI 不依赖公网、不靠等待真实
 * 交易所开盘，也仍然在验证 provider/settings/feed 这整条链，而不是 mock 浏览器。
 *
 * 返回形状与 Binance klines 一致：[openTime, open, high, low, close, volume, ...]。
 * 1 分钟序列给 48 根；日线按请求的 [from,to) 生成上一交易日 + 今日。
 *
 * @module e2e/fixtures/market-server
 */

import { createServer } from 'node:http';

const DAY = 86_400_000;
const MINUTE = 60_000;

/** 有名字的标的用固定价位，其余（10k fixture 的 TSTxxxx）用稳定哈希。 */
const KNOWN = {
  // prevRatio 让每只票的 24h 涨跌幅不同，排序故事才能真的改变行序。
  BTCUSDT: { base: 80_000, step: 0.0012, volume: 12_000, prevRatio: 0.98 },
  ETHUSDT: { base: 2_400, step: 0.0016, volume: 30_000, prevRatio: 1.01 },
  SOLUSDT: { base: 100, step: 0.0021, volume: 90_000, prevRatio: 0.99 },
  BNBUSDT: { base: 700, step: 0.0018, volume: 20_000, prevRatio: 0.995 },
};

/** 稳定哈希：同一个 symbol 每次运行都一样。 */
function hashOf(text) {
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  }
  return hash;
}

/** 一个 symbol 的确定性参数。 */
function profileOf(symbol) {
  const known = KNOWN[symbol];
  if (known !== undefined) return known;
  const hash = hashOf(symbol);
  return {
    base: 10 + (hash % 190),
    step: 0.002,
    volume: 1_000 + (hash % 5_000),
    prevRatio: 0.97 + (hash % 7) / 100,
  };
}

/** 日内价格（以今日开盘为基准，围绕 base 做平滑波动，最后收在 base 附近）。 */
function priceAt(profile, index, count) {
  const progress = count <= 1 ? 1 : index / (count - 1);
  const wave = Math.sin(index / 5) * profile.step * 0.3;
  return profile.base * (1 + (progress - 1) * profile.step + wave);
}

/** 生成 1 分钟 K 线。 */
function minuteBars(symbol, from, to, limit) {
  const profile = profileOf(symbol);
  const step = MINUTE;
  const start = Math.floor(from / step) * step;
  const end = Math.floor(to / step) * step;
  const count = Math.max(0, Math.min(limit, Math.floor((end - start) / step)));
  const bars = [];
  let previous = priceAt(profile, 0, count);
  for (let index = 0; index < count; index += 1) {
    const time = start + index * step;
    const close = index === count - 1 ? profile.base : priceAt(profile, index, count);
    const open = index === 0 ? previous : priceAt(profile, index - 1, count);
    const high = Math.max(open, close) * 1.001;
    const low = Math.min(open, close) * 0.999;
    bars.push([
      time,
      open.toFixed(8),
      high.toFixed(8),
      low.toFixed(8),
      close.toFixed(8),
      String(profile.volume),
    ]);
    previous = close;
  }
  return bars;
}

/** 生成日线：上一交易日 + 今日（今日是正在形成的那根）。 */
function dailyBars(symbol, from, to, limit) {
  const profile = profileOf(symbol);
  const start = Math.floor(from / DAY) * DAY;
  const end = Math.floor(to / DAY) * DAY;
  const bars = [];
  for (let time = start; time < end; time += DAY) {
    const isToday = time >= end - DAY;
    const previousClose = profile.base * profile.prevRatio;
    const open = isToday ? previousClose : profile.base * (profile.prevRatio - 0.002);
    const close = isToday ? profile.base : previousClose;
    const high = Math.max(open, close) * 1.02;
    const low = Math.min(open, close) * 0.98;
    bars.push([
      time,
      open.toFixed(8),
      high.toFixed(8),
      low.toFixed(8),
      close.toFixed(8),
      isToday ? String(profile.volume) : String(profile.volume * 0.8),
    ]);
  }
  return bars.slice(-limit);
}

/**
 * 启动本地行情服务。
 * @returns {Promise<{url: string, close: () => Promise<void>}>} 服务地址与关闭函数。
 */
export async function startMarketServer() {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/health') {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end('ok');
      return;
    }
    if (url.pathname !== '/api/v3/klines') {
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ code: -1, msg: 'not found' }));
      return;
    }
    const symbol = (url.searchParams.get('symbol') ?? '').toUpperCase();
    const interval = url.searchParams.get('interval') ?? '1m';
    const from = Number(url.searchParams.get('startTime'));
    const to = Number(url.searchParams.get('endTime'));
    const limit = Math.max(1, Math.min(1_000, Number(url.searchParams.get('limit')) || 48));
    if (symbol === '' || !Number.isFinite(from) || !Number.isFinite(to)) {
      response.writeHead(400, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ code: -1121, msg: 'bad symbol or window' }));
      return;
    }
    const bars = interval === '1d'
      ? dailyBars(symbol, from, to, limit)
      : minuteBars(symbol, from, to, limit);
    response.writeHead(200, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    });
    response.end(JSON.stringify(bars));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => { server.close(() => resolve()); }),
  };
}
