/**
 * ccxt paper 的账户级只读数据：费率、杠杆档位。
 *
 * 需要交易所的签名接口（`fetchTradingFee` / `fetchLeverageTiers`）。paper 只读，
 * 绝不下单；没有配置 Key 或交易所不支持时返回 undefined，由执行器用 preset。
 *
 * @module dsh-invest-provider-ccxt/host/paper-account
 */

import type { EgressFetch, PaperAccountData, PaperAccountFees, PaperLeverageBracket } from 'dsh-invest';
import { loadCcxtExchange, type CcxtExchangeLike, type CcxtLoader } from './venue.ts';

/** 构造参数。 */
export interface CcxtPaperAccountOptions {
  readonly egress: () => Promise<EgressFetch>;
  /** ccxt 交易所 id。 */
  readonly exchange: string;
  /** 只读凭据；没有配置时 undefined。 */
  readonly credentials?: () => Promise<{ readonly apiKey: string; readonly apiSecret: string } | undefined>;
  readonly load?: CcxtLoader;
  readonly warn?: (message: string) => void;
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 单合约读数是数组，批量接口以 unified symbol 为键。 */
async function tierBracket(exchange: CcxtExchangeLike, symbol: string): Promise<PaperLeverageBracket | undefined> {
  let tiers: unknown;
  if (exchange.fetchMarketLeverageTiers && exchange.has?.fetchMarketLeverageTiers !== false) {
    tiers = await exchange.fetchMarketLeverageTiers(symbol);
  } else if (exchange.fetchLeverageTiers && exchange.has?.fetchLeverageTiers !== false) {
    const result = await exchange.fetchLeverageTiers([symbol]);
    tiers = Array.isArray(result)
      ? recordOf(result.find(row => recordOf(row)?.symbol === symbol))?.tiers
      : recordOf(result)?.[symbol];
  }
  if (!Array.isArray(tiers)) return undefined;
  let max: number | undefined;
  let maintenanceMarginBps: number | undefined;
  for (const tier of tiers) {
    const row = recordOf(tier);
    if (row?.symbol !== undefined && row.symbol !== symbol) continue;
    const value = numberOf(row?.maxLeverage);
    const bps = bpsOf(row?.maintenanceMarginRate);
    if (value !== undefined && value >= 1 && (max === undefined || value > max)) {
      max = value;
      maintenanceMarginBps = bps !== undefined && bps >= 0 && bps < 10_000 ? bps : undefined;
    } else if (max === undefined && bps !== undefined && bps >= 0 && bps < 10_000) {
      maintenanceMarginBps ??= bps;
    }
  }
  if (max === undefined && maintenanceMarginBps === undefined) return undefined;
  return { ...(max !== undefined && { maxLeverage: max }), ...(maintenanceMarginBps !== undefined && { maintenanceMarginBps }) };
}

export async function tierMaximum(exchange: CcxtExchangeLike, symbol: string): Promise<number | undefined> {
  return (await tierBracket(exchange, symbol))?.maxLeverage;
}

/** 分数（0.0002）→ 基点。 */
function bpsOf(value: unknown): number | undefined {
  const rate = numberOf(value);
  return rate !== undefined ? rate * 10_000 : undefined;
}

/**
 * 造一个 ccxt 的只读账户数据面。
 * @param options - 出站面、交易所、凭据读取器与诊断出口。
 * @returns `PaperAccountData`；没有凭据/能力时各方法返回 undefined。
 */
export function createCcxtPaperAccountData(options: CcxtPaperAccountOptions): PaperAccountData {
  const load = options.load ?? loadCcxtExchange;
  let exchangePromise: Promise<CcxtExchangeLike> | undefined;
  let warnedFees = false;
  let warnedBracket = false;

  const exchangeOf = async (): Promise<CcxtExchangeLike> => {
    if (exchangePromise !== undefined) return exchangePromise;
    const credentials = await options.credentials?.().catch(() => undefined);
    exchangePromise = load(options.exchange, async (url, init) => {
      const egress = await options.egress();
      return await egress(url, init as Parameters<EgressFetch>[1]);
    }, credentials === undefined ? {} : { apiKey: credentials.apiKey, secret: credentials.apiSecret });
    return exchangePromise;
  };

  return {
    source: 'live',

    async fees(symbol): Promise<PaperAccountFees | undefined> {
      try {
        const exchange = await exchangeOf();
        if (typeof exchange.fetchTradingFee !== 'function') return undefined;
        const body = await exchange.fetchTradingFee(symbol);
        const record = recordOf(body);
        const makerBps = bpsOf(record?.['maker']);
        const takerBps = bpsOf(record?.['taker']);
        return makerBps === undefined || takerBps === undefined ? undefined : { makerBps, takerBps };
      } catch (error) {
        if (!warnedFees) {
          warnedFees = true;
          options.warn?.(`[ccxt-paper] 读取交易费率失败，暂用 preset：${error instanceof Error ? error.message : String(error)}`);
        }
        return undefined;
      }
    },

    async leverageBracket(symbol) {
      try {
        const exchange = await exchangeOf();
        return await tierBracket(exchange, symbol);
      } catch (error) {
        if (!warnedBracket) {
          warnedBracket = true;
          options.warn?.(`[ccxt-paper] 读取杠杆档位失败，暂用 preset：${error instanceof Error ? error.message : String(error)}`);
        }
        return undefined;
      }
    },
  };
}
