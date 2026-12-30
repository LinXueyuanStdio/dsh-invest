/**
 * Binance USDⓈ-M / COIN-M 的标记价 / 资金费率 / 最新价。
 *
 * 这三项在期货 WS 上是 `markPrice@1s` 与 `@ticker` 频道，但部分网络/地区只放行
 * 深度频道（BTCUSDT 的 depth 有帧、markPrice/ticker 永远空）。这里把它们收成一份
 * **只读 dataset**：宿主按 2s 地板轮询 REST，页面拿到的仍是同一条 WS 推送。
 *
 * 数据源是 Binance 自己的公开 REST（币本位用 /dapi/v1）：
 * - `/fapi/v1/premiumIndex`：markPrice / indexPrice / lastFundingRate / nextFundingTime
 * - `/fapi/v1/ticker/price`：最新成交价
 *
 * @module dsh-invest-provider-binance/host/premium-index
 */

import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import { readJson } from './dataset-http.ts';
import { quoteRecord } from './binance-rest.ts';
import { COINM_BASE, FUTURES_BASE } from '../shared/descriptor.ts';

/** dataset id。 */
export const BINANCE_PREMIUM_DATASET = 'binance:premium-index';

/** 一帧资金费率/标记价。 */
export interface BinancePremiumPayload {
  readonly ticker: string;
  readonly markPrice?: number;
  readonly indexPrice?: number;
  readonly last?: number;
  readonly fundingRate?: number;
  readonly nextFundingTime?: number;
  readonly markTime?: number;
  readonly lastTime?: number;
  readonly at: number;
}

function failure(code: 'bad-args' | 'rate-limited' | 'upstream-error', message: string): Error {
  return Object.assign(new Error(message), { code });
}

function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

export function validatePremium(data: unknown): true | string {
  if (typeof data !== 'object' || data === null) return 'Expected Binance quote';
  const { ticker, markPrice, last } = data as Partial<BinancePremiumPayload>;
  if (typeof ticker !== 'string' || !ticker.trim()) return 'Expected ticker';
  if (!(typeof markPrice === 'number' && Number.isFinite(markPrice) && markPrice > 0)) return 'Invalid mark price';
  if (!(typeof last === 'number' && Number.isFinite(last) && last > 0)) return 'Invalid last price';
  return true;
}

/**
 * 造资金费率/标记价 dataset。
 * @param options - 上游 origin（测试注入）。
 * @returns dataset。
 */
export function createPremiumIndexDataset(options: { readonly origin?: string } = {}): DatasetProvider {
  return {
    id: BINANCE_PREMIUM_DATASET,
    title: { zh: 'Binance 资金费率 / 标记价', en: 'Binance funding / mark price' },
    description: {
      zh: 'USDⓈ-M / COIN-M 永续的资金费率、下次结算时间、标记价与最新价（2s 轮询）',
      en: 'USDⓈ-M / COIN-M perpetual funding rate, next settlement, mark and last price (2s poll)',
    },
    minIntervalMs: 2_000,
    cacheTtlMs: 2_000,
    classifyError(error) {
      return (error as { code?: unknown }).code === 'rate-limited' ? 'rate-limited' : undefined;
    },
    params: {
      ticker: { type: 'string', description: '上游 symbol，例如 BTCUSDT 或 BTCUSD_PERP' },
    },
    async read(ctx: DatasetReadContext): Promise<BinancePremiumPayload> {
      const raw = ctx.params['ticker'];
      if (typeof raw !== 'string' || raw.trim() === '') throw failure('bad-args', 'ticker 必填');
      const ticker = raw.trim().toUpperCase();
      const inverse = /_(?:PERP|\d{6})$/.test(ticker);
      const origin = options.origin ?? (inverse ? COINM_BASE : FUTURES_BASE);
      const base = origin + (inverse ? '/dapi/v1' : '/fapi/v1');
      const symbol = encodeURIComponent(ticker);
      const [premiumBody, priceBody] = await Promise.all([
        readJson(ctx.port, `${base}/premiumIndex?symbol=${symbol}`),
        readJson(ctx.port, `${base}/ticker/price?symbol=${symbol}`),
      ]);
      const premium = quoteRecord(premiumBody, ticker);
      const price = quoteRecord(priceBody, ticker);
      if (premium === undefined) throw failure('upstream-error', 'Binance premiumIndex 返回的不是对象。');
      const markPrice = numberOf(premium['markPrice']);
      const indexPrice = numberOf(premium['indexPrice']);
      const fundingRate = numberOf(premium['lastFundingRate']);
      const nextFundingTime = numberOf(premium['nextFundingTime']);
      const last = numberOf(price?.['price']);
      // 两个 REST 请求独立返回，不能用慢请求的完成时刻给另一份报价续期。
      const markTime = numberOf(premium['time']);
      const lastTime = numberOf(price?.['time']);
      const payload = {
        ticker,
        ...(markTime === undefined ? {} : { markTime }),
        ...(lastTime === undefined ? {} : { lastTime }),
        ...(markPrice === undefined ? {} : { markPrice }),
        ...(indexPrice === undefined ? {} : { indexPrice }),
        ...(fundingRate === undefined ? {} : { fundingRate }),
        ...(nextFundingTime === undefined ? {} : { nextFundingTime }),
        ...(last === undefined ? {} : { last }),
        at: Date.now(),
      };
      const verdict = validatePremium(payload);
      if (verdict !== true) throw failure('upstream-error', verdict);
      return payload;
    },
  };
}
