import type { PaperAccountData, PaperLeverageBracket, TradingAccount } from 'dsh-invest';
import type { BinancePaperPublic } from './binance-paper-public.ts';
import { quoteRecord, type BinanceCredentials, type BinanceRest } from './binance-rest.ts';

export async function readLeverageBracket(
  rest: BinanceRest, kind: 'usdm' | 'coinm', account: TradingAccount, credentials: BinanceCredentials, symbol: string,
): Promise<PaperLeverageBracket | undefined> {
  // DAPI v1 按 pair 合并，只有 v2 能区分同一币对的不同合约。
  const path = kind === 'usdm' ? '/fapi/v1/leverageBracket' : '/dapi/v2/leverageBracket';
  const body = await rest.request(account, 'GET', path, { symbol }, credentials);
  const row = quoteRecord(body, symbol);
  if (row?.symbol !== symbol) return undefined;
  const tiers = rest.rowsOf(row, 'brackets');
  const first = tiers.find(tier => rest.numberField(tier, 'bracket') === 1) ?? tiers[0];
  if (!first) return undefined;
  const maxLeverage = rest.numberField(first, 'initialLeverage') ?? rest.numberField(first, 'maxLeverage');
  const ratio = rest.numberField(first, 'maintMarginRatio');
  return {
    ...(maxLeverage && Number.isSafeInteger(maxLeverage) && maxLeverage > 0 && { maxLeverage }),
    ...(ratio && ratio > 0 && { maintenanceMarginBps: ratio * 10_000 }),
  };
}

export function createLeverageCap(rest: BinanceRest, kind: 'usdm' | 'coinm', now: () => number) {
  const caps = new Map<string, { cap: number; until: number }>();
  return async (account: TradingAccount, credentials: BinanceCredentials, symbol: string) => {
    const key = JSON.stringify([account.mode, account.connectionId, account.id, symbol]);
    const cached = caps.get(key);
    if (cached && cached.until > now()) return cached.cap;
    const bracket = await readLeverageBracket(rest, kind, account, credentials, symbol).catch(() => undefined);
    const cap = bracket?.maxLeverage;
    if (cap !== undefined) caps.set(key, { cap, until: now() + 60_000 });
    return cap;
  };
}

export function paperBrackets(options: { accountData?: PaperAccountData; publicData?: BinancePaperPublic }) {
  const cache = new Map<string, PaperLeverageBracket>();
  async function load(symbol: string) {
    const account = await options.accountData?.leverageBracket(symbol).catch(() => undefined);
    const maxLeverage = account?.maxLeverage ?? await options.publicData?.leverageMax?.(symbol).catch(() => undefined);
    if (maxLeverage && maxLeverage > 0) cache.set(symbol, { ...account, maxLeverage });
    else if (account && !cache.has(symbol)) cache.set(symbol, account);
    return cache.get(symbol)?.maxLeverage;
  }
  return { cache, load };
}
