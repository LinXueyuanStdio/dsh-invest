/**
 * 本地东财替身：只换 `600519` 的当天分时，其余请求原样转发真实上游。
 *
 * 东财的 `push2his` 按 IP 封（文档里记了「探测 6 次后被断连」），CI 与开发机都可能
 * 拿不到，而详情页「分时」tab 的故事需要一个确定的响应。只伪造 `secid=1.600519`
 * 一条：其它 `trends2`（行情页四个指数）与 `kline` 照常打真实上游，所以同一个
 * 进程里别的东财故事不受影响。
 *
 * 数据是**线性**的：价格每分钟 +0.30、均价 +0.15，昨收 1475.6。这样故事可以断言
 * 具体数字（最新 1547.70 / 均价 1511.85 / 涨跌 +72.10 4.89%），而不是只看「有字」。
 *
 * @module e2e/fixtures/mock-eastmoney
 */

import { createServer } from 'node:http';

/** 真实上游；非 trends2-600519 的请求都转给它。 */
const UPSTREAM = 'https://push2his.eastmoney.com';

/** 只伪造这一只。 */
const SECID = '1.600519';

/** 昨收。 */
const PREV_CLOSE = 1475.6;

/** 全天 240 分钟（A 股：09:30–11:29 + 13:00–14:59）。 */
const POINTS = 240;

/** 精确到百分位的字符串，避免浮点尾巴进 JSON。 */
function money(value) {
  return value.toFixed(2);
}

/** 第 i 分钟的时间戳（北京时间）。 */
function stampOf(index) {
  const morning = index < 120;
  const minutes = morning ? 9 * 60 + 30 + index : 13 * 60 + (index - 120);
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return `2026-11-27 ${hh}:${mm}`;
}

/**
 * 一行 `trends2`：时间, 开, 收, 高, 低, 量, 额, 均价。
 * @param index - 第几分钟（0 起）。
 * @returns 逗号分隔的一行。
 */
function rowOf(index) {
  const price = 1476 + index * 0.3;
  const average = 1476 + index * 0.15;
  return [
    stampOf(index),
    money(price), money(price), money(price + 0.2), money(price - 0.2),
    '1000', money(price * 1000), money(average),
  ].join(',');
}

/** 一份完整的 `trends2` 响应。 */
function trendBody() {
  return JSON.stringify({
    rc: 0,
    rt: 6,
    svr: 177618784,
    data: {
      preClose: PREV_CLOSE,
      trends: Array.from({ length: POINTS }, (_, index) => rowOf(index)),
    },
  });
}

/**
 * 把请求原样转发给真实上游。
 * @param request - 进来的请求。
 * @param response - 出去的响应。
 */
async function forward(request, response) {
  try {
    const upstream = await fetch(`${UPSTREAM}${request.url ?? '/'}`, {
      method: request.method,
      headers: { 'user-agent': 'dsh-invest-e2e', referer: 'https://quote.eastmoney.com/' },
    });
    const text = await upstream.text();
    response.writeHead(upstream.status, { 'content-type': 'application/json' });
    response.end(text);
  } catch (error) {
    response.writeHead(502, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ rc: 1, data: null, msg: String(error) }));
  }
}

/**
 * 起一个替身。
 * @returns `{url, close}`；端口由系统分配。
 */
export async function startMockEastmoney() {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const isTrends = url.pathname === '/api/qt/stock/trends2/get' && url.searchParams.get('secid') === SECID;
    if (!isTrends) {
      void forward(request, response);
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(trendBody());
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('mock eastmoney: no port');
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve) => { server.close(resolve); }),
  };
}
