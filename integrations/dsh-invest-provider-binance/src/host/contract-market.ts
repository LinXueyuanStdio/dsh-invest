import type { ContractQuery, EgressPort } from 'dsh-invest';
import { COINM_BASE, FUTURES_BASE } from '../shared/descriptor.ts';
import { INVERSE_MARKET, LINEAR_MARKET, upstreamTickerOf } from '../shared/market.ts';
import { onlineFundingUrl } from './binance-online-funding.ts';
import { toFundingRecord } from './binance-usdm-funding.ts';
import { contractReplay, invalid, marginConfig, type MarkMinute } from './contract-replay.ts';

const MINUTE = 60000;

function unavailable(message: string): never {
  throw Object.assign(new Error(message), { code: 'data-unavailable' });
}

/** 只读公开行情，不读取账户凭据。所有时间区间为左闭右开。 */
export async function binanceContractReplay(query: ContractQuery, port: EgressPort) {
  const { market, step, from, to } = query;
  if (market !== LINEAR_MARKET && market !== INVERSE_MARKET) return undefined;
  const config = marginConfig(query.margin);
  const inverse = market === INVERSE_MARKET;
  const symbol = upstreamTickerOf(query);
  if (step < MINUTE || step % MINUTE || from % MINUTE || to <= from || to > Date.now()) {
    invalid('合约回测仅支持已收盘的整分钟及以上周期');
  }
  const base = inverse ? COINM_BASE + '/dapi/v1' : FUTURES_BASE + '/fapi/v1';
  async function get(url: string) {
    const response = await port.fetchJson(url, { timeoutMs: 30000 });
    if (response.status !== 200) unavailable('合约数据不可用 ' + symbol + ' HTTP ' + response.status);
    return response.body;
  }
  const metadata = await get(base + '/exchangeInfo') as { symbols?: Record<string, unknown>[] };
  const info = metadata?.symbols?.find(s => s.symbol === symbol);
  if (!info || info.contractType !== 'PERPETUAL' || !Array.isArray(info.filters)) unavailable('缺少永续合约规格 ' + symbol);
  const filters = info.filters as Record<string, unknown>[];
  const filter = (key: string) => filters.find(f => f.filterType === key);
  const lot = filter('LOT_SIZE');
  const marketLot = filter('MARKET_LOT_SIZE') ?? lot;
  const face = inverse ? Number(info.contractSize) : 1;
  const tick = Number(filter('PRICE_FILTER')?.tickSize);
  const lotStep = Math.max(Number(lot?.stepSize), Number(marketLot?.stepSize));
  const minQty = Math.max(Number(lot?.minQty), Number(marketLot?.minQty));
  const limitLot = { lot: Number(lot?.stepSize), minQty: Number(lot?.minQty), maxQty: Number(lot?.maxQty) };
  const maxQty = Math.min(Number(lot?.maxQty), Number(marketLot?.maxQty));
  const minNotional = Number(filter('MIN_NOTIONAL')?.notional ?? 0);
  if (typeof info.marginAsset !== 'string' || !info.marginAsset || !Number.isFinite(minNotional)
    || ![tick, face, lotStep, minQty, maxQty, ...Object.values(limitLot)].every(v => v > 0 && Number.isFinite(v))) {
    unavailable('合约面值或交易精度不可用 ' + symbol);
  }
  const minutes: MarkMinute[] = [];
  for (let start = from; start < to; start += 1000 * MINUTE) {
    const end = Math.min(to, start + 1000 * MINUTE);
    const params = new URLSearchParams({ symbol, interval: '1m', startTime: String(start), endTime: String(end - 1), limit: '1000' });
    const rows = await get(base + '/markPriceKlines?' + params);
    if (!Array.isArray(rows) || rows.length !== (end - start) / MINUTE) unavailable('分钟标记价格未覆盖 ' + start);
    for (const row of rows) {
      if (!Array.isArray(row)) unavailable('无效分钟标记价格');
      const time = Number(row[0]), open = Number(row[1]), high = Number(row[2]), low = Number(row[3]), close = Number(row[4]);
      if (time !== from + minutes.length * MINUTE || ![open, high, low, close].every(v => Number.isFinite(v) && v > 0)
        || low > Math.min(open, close) || high < Math.max(open, close)) unavailable('无效分钟标记价格 ' + time);
      minutes.push({ time, open, high, low, close });
    }
  }
  let cursor = from;
  const maxGap = 8 * 3600000;
  let last = from;
  while (cursor < to) {
    const rows = await get(onlineFundingUrl(inverse ? 'coinm' : 'usdm', symbol, cursor, to - 1));
    if (!Array.isArray(rows)) unavailable('资金费历史不可用');
    for (const row of rows) {
      const record = toFundingRecord(row);
      if (!record || record.eventTime < cursor || record.eventTime >= to || row.symbol !== symbol) unavailable('资金费记录无效');
      const at = Math.floor((record.eventTime - from) / MINUTE);
      const minute = minutes[at];
      if (!minute || minute.funding || minute.time - last > maxGap) unavailable('资金费记录重复或缺失');
      const mark = record.markPrice;
      if (mark === undefined || !(mark > 0)) unavailable('资金费标记价格无效');
      minute.funding = { rate: record.fundingRate, mark, time: record.eventTime };
      cursor = record.eventTime + 1;
      last = minute.time;
    }
    if (rows.length < 1000) break;
  }
  // 短区间可能刚好跨过一个常规结算时点，仅检查相邻记录间隔不足以识别缺失。
  for (let due = Math.ceil(from / maxGap) * maxGap; due < to; due += maxGap) {
    if (!minutes[(due - from) / MINUTE]?.funding) unavailable('资金费历史未覆盖结算时点 ' + due);
  }
  if (to - last > maxGap) unavailable('资金费历史未覆盖回测区间');
  return contractReplay({ symbol, inverse, face, currency: info.marginAsset, tick, lot: lotStep, minQty, maxQty, minNotional, limitLot },
    config, minutes, step);
}
