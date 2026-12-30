/**
 * 资金费率/标记价的数据接缝。
 *
 * 期货 WS 的 markPrice/ticker 频道在部分网络没有帧（同一连接的 depth 正常）。这里
 * 走核心的数据面订阅一份 provider 自己的 dataset：宿主按 2s 轮询 Binance REST，
 * 浏览器拿到的仍是同一条推送。
 *
 * @module dsh-invest-provider-binance/client/premium-data
 */

/** 一帧资金费率/标记价；字段缺失就是上游没给。 */
export interface PremiumFacts {
  readonly at?: number;
  readonly markTime?: number;
  readonly lastTime?: number;
  readonly markPrice?: number;
  readonly indexPrice?: number;
  readonly last?: number;
  readonly fundingRate?: number;
  readonly nextFundingTime?: number;
}

interface DatasetEventLike {
  readonly stale?: boolean;
  readonly asOf?: number;
  readonly data?: unknown;
}

/** 核心 `ctx.invest.data` 的最小面。 */
export interface InvestDataLike {
  refresh?(scene: string, params: unknown): void;
  subscribe(
    scene: string,
    params: unknown,
    onData: (event: DatasetEventLike) => void,
    onError?: (error: unknown) => void,
    onStatus?: (status: string) => void,
  ): () => void;
}

/** 交易票据的标记价场景。 */
export const PREMIUM_SCENE = 'ticket:binance-premium';

let installed: InvestDataLike | undefined;
const installListeners = new Set<() => void>();

/** 插件 `apply` 时装/卸核心数据面；`undefined` 表示这个部署没有数据面。 */
export function installPremiumData(data: InvestDataLike | undefined): void {
  installed = data;
  for (const listener of [...installListeners]) {
    try { listener(); } catch { /* 一个订阅者抛错不影响其它订阅者 */ }
  }
}

/** 数据面晚到时通知票据重订；返回退订。 */
export function subscribePremiumData(listener: () => void): () => void {
  installListeners.add(listener);
  return () => { installListeners.delete(listener); };
}

/** 当前数据面。 */
export function premiumData(): InvestDataLike | undefined {
  return installed;
}

/** 从 `ctx.invest` 里再证一次 `data.scene.subscribe` 的形状。 */
export function premiumDataOf(value: unknown): InvestDataLike | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const face = value as { readonly features?: unknown; readonly data?: unknown };
  if (!Array.isArray(face.features) || !face.features.includes('datasets')) return undefined;
  const data = (face.data as { scene?: unknown } | undefined)?.scene;
  if (typeof data !== 'object' || data === null) return undefined;
  const subscribe = (data as { readonly subscribe?: unknown }).subscribe;
  return typeof subscribe === 'function' ? data as InvestDataLike : undefined;
}

/** 行情面 ticker → 上游 symbol（`linear-usdt:BTC/USDT` → `BTCUSDT`）。 */
export function premiumTickerOf(instrument: string): string {
  const clean = instrument.replace(/^(?:[a-z][a-z0-9-]*(?::|\.))+/, '');
  const pair = clean.split(':')[0] ?? clean;
  return pair.replaceAll(/[/_-]/gu, '').toUpperCase();
}

/** 上游 payload → 可读事实；数字字段坏掉只丢那一个。 */
export function premiumFactsOf(value: unknown, expectedTicker?: string): PremiumFacts | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (expectedTicker !== undefined && record['ticker'] !== expectedTicker) return undefined;
  const number = (key: string): number | undefined => {
    const raw = record[key];
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
    if (typeof raw === 'string' && raw.trim() !== '') {
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : undefined;
    }
    return undefined;
  };
  const markPrice = number('markPrice');
  const indexPrice = number('indexPrice');
  const last = number('last');
  const fundingRate = number('fundingRate');
  const nextFundingTime = number('nextFundingTime');
  const at = number('at');
  const markTime = number('markTime');
  const lastTime = number('lastTime');
  if (markPrice === undefined && last === undefined && fundingRate === undefined) return undefined;
  return {
    ...(at === undefined ? {} : { at }),
    ...(markTime === undefined ? {} : { markTime }),
    ...(lastTime === undefined ? {} : { lastTime }),
    ...(markPrice === undefined ? {} : { markPrice }),
    ...(indexPrice === undefined ? {} : { indexPrice }),
    ...(last === undefined ? {} : { last }),
    ...(fundingRate === undefined ? {} : { fundingRate }),
    ...(nextFundingTime === undefined ? {} : { nextFundingTime }),
  };
}
