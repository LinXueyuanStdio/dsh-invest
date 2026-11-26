/**
 * 腾讯逐笔（分笔）：`appn=detail&action=data` 一页 70 笔，`p` 从 0 递增，翻过末页回空 body。
 *
 * 三个上游事实决定了这里的形状：
 *
 * 1. **没有「取最近 N 笔」的参数**。最新成交在**末页**，而末页号只能试出来 ——
 *    页号单调（p 有数据、p+1 空就是末页），所以冷启动用倍增 + 折半，约 12 次请求；
 *    稳态只重读末页一次。
 * 2. **只有 `HH:MM:SS`，没有日期**。交易日必须由报价快照给：开盘前上游可能还挂着
 *    上一交易日的明细，用本地时钟拼日期会把它标成今天。
 * 3. **响应是纯 ASCII**（数字、`/`、`|`、`B/S/M`），所以按普通文本取就行，
 *    不需要 `binary` 与 GBK 解码。
 *
 * 量是**手**、额是元；这里是约 3 秒一笔的分笔，不是 Level-2 逐笔。
 *
 * @module dsh-invest-provider-tencent-finance/host/ticks
 */

import type { DetailPorts } from 'dsh-invest';

const TICK_URL = 'https://stock.gtimg.cn/data/index.php';
const UA = 'Mozilla/5.0 (compatible; dsh-invest ticks)';

/** 上游一页的笔数；末页可能不满。 */
export const TICK_PAGE_SIZE = 70;

/** 页号上限。最活跃的票全天约 4800 笔 / 69 页，300 是格式变化时的止损。 */
const MAX_PAGES = 300;

const SHANGHAI_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 一笔逐笔。`seq` 是上游当日的连续序号，既是游标也是去重 id。 */
export interface TencentTick {
  readonly seq: number;
  readonly clock: string;
  readonly price: number;
  /** 手。 */
  readonly volume: number;
  /** 元。 */
  readonly amount: number;
  readonly side?: 'buy' | 'sell';
}

/** 一页；`page` 是上游回报的页号，用来确认没有跳页。 */
export interface TencentTickPage {
  readonly page: number;
  readonly ticks: readonly TencentTick[];
}

/** 逐笔读取面；测试注入替身时不必伪造 `fetchJson`。 */
export interface TencentTickReader {
  readPage(ports: DetailPorts, symbol: string, page: number): Promise<TencentTickPage | undefined>;
  findLastPage(ports: DetailPorts, symbol: string): Promise<number | undefined>;
}

/** 逐笔的交易日（上海）；时间戳不可解析时 undefined。 */
export function tickDayOf(timestamp: number): string | undefined {
  if (!Number.isFinite(timestamp)) return undefined;
  return SHANGHAI_DAY.format(new Date(timestamp));
}

/** `HH:MM:SS` + 上海交易日 → epoch ms。A 股全年无夏令时，固定 `+08:00`。 */
export function tickTimeOf(day: string, clock: string): number {
  return Date.parse(`${day}T${clock}+08:00`);
}

function numberAt(raw: string): number | undefined {
  if (raw.trim() === '') return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * 把一页原文解析成逐笔。
 * @param body - `v_detail_data_<symbol>=[<page>,"…"]` 原文。
 * @param symbol - 腾讯 symbol；用来核对响应里的变量名。
 * @returns 这一页；空响应表示末页之后（含上游对越界页回的空 body）。
 */
export function parseTickPage(body: unknown, symbol: string): TencentTickPage | undefined {
  const text = typeof body === 'string' ? body.trim() : '';
  if (text === '') return undefined;
  const match = new RegExp(`^v_detail_data_${symbol}=\\[(\\d+),"([^"]*)"\\];?$`).exec(text);
  if (match === null) {
    throw new Error(`腾讯逐笔 ${symbol} 的响应不是预期格式：${text.slice(0, 80)}`);
  }
  const content = match[2] ?? '';
  if (content === '') return undefined;
  const ticks: TencentTick[] = [];
  for (const item of content.split('|')) {
    const parts = item.split('/');
    if (parts.length !== 7) throw new Error(`腾讯逐笔 ${symbol} 的记录字段不是 7 段：${item}`);
    const [rawSeq = '', clock = '', rawPrice = '', , rawVolume = '', rawAmount = '', side = ''] = parts;
    const seq = Number(rawSeq);
    const price = numberAt(rawPrice);
    const volume = numberAt(rawVolume);
    const amount = numberAt(rawAmount);
    if (!Number.isInteger(seq) || seq < 0
      || !/^\d\d:\d\d:\d\d$/.test(clock)
      || price === undefined || volume === undefined || amount === undefined
      || (side !== 'B' && side !== 'S' && side !== 'M')) {
      throw new Error(`腾讯逐笔 ${symbol} 的记录认不出：${item}`);
    }
    ticks.push({
      seq,
      clock,
      price,
      volume,
      amount,
      ...(side === 'B' ? { side: 'buy' as const } : side === 'S' ? { side: 'sell' as const } : {}),
    });
  }
  return { page: Number(match[1]), ticks };
}

/**
 * 读一页逐笔。
 * @param ports - 出站面。
 * @param symbol - 腾讯 symbol（`sh600519`）。
 * @param page - 页号，0 起。
 * @returns 这一页；末页之后返回 undefined。
 */
export async function readTickPage(
  ports: DetailPorts,
  symbol: string,
  page: number,
): Promise<TencentTickPage | undefined> {
  const response = await ports.fetchJson(`${TICK_URL}?appn=detail&action=data&c=${symbol}&p=${page}`, {
    headers: { 'user-agent': UA },
  });
  if (response.status === 429) throw new Error('腾讯逐笔被限速');
  if (response.status < 200 || response.status >= 300) throw new Error(`腾讯逐笔返回 HTTP ${response.status}`);
  const parsed = parseTickPage(response.body, symbol);
  if (parsed !== undefined && parsed.page !== page) {
    throw new Error(`腾讯逐笔 ${symbol} 第 ${page} 页回报的页号是 ${parsed.page}`);
  }
  return parsed;
}

/**
 * 找末页：先倍增求出上界，再折半。
 *
 * 冷启动拿「最新一屏」只能这么走 —— 上游不接受负页号，也不给总页数。
 * @param ports - 出站面。
 * @param symbol - 腾讯 symbol。
 * @returns 最后一个有数据的页号；第 0 页就空（当日还没有成交）时 undefined。
 */
export async function findLastPage(ports: DetailPorts, symbol: string): Promise<number | undefined> {
  if (await readTickPage(ports, symbol, 0) === undefined) return undefined;
  let low = 0;
  let high = 1;
  while (high <= MAX_PAGES) {
    if (await readTickPage(ports, symbol, high) === undefined) break;
    low = high;
    high *= 2;
  }
  while (low + 1 < high) {
    const mid = Math.floor((low + high) / 2);
    if (await readTickPage(ports, symbol, mid) === undefined) high = mid;
    else low = mid;
  }
  return low;
}

/** 生产用的逐笔读取面。 */
export const tencentTickReader: TencentTickReader = { readPage: readTickPage, findLastPage };
