import { SGX_HOLIDAYS } from 'dsh-invest-market-calendars';
import { ASX_HOLIDAYS, B3_HOLIDAYS, LSE_HOLIDAYS, SIX_HOLIDAYS, TSX_HOLIDAYS } from '../shared/calendar.ts';
import type { MarketDecl, SymbolRow, VenueManifest } from 'dsh-invest';
import { yahooQuotes } from './quotes.ts';
import { staticCatalog } from './static-catalog.ts';
import { chartHistory } from './venue.ts';

interface Market {
  readonly region: string;
  readonly name: readonly [string, string];
  readonly family: 'stock' | 'spot' | 'fx';
  readonly pattern: RegExp;
  readonly clock?: MarketDecl['clock'];
  readonly symbols: readonly [string, string][];
}

function clock(timezone: string, holidays: readonly string[], ...sessions: [string, string][]) {
  return { timezone, holidays, sessions: sessions.map(([open, close]) => ({ open, close })) };
}

const markets: readonly Market[] = [
  {
    region: 'ca', name: ['加拿大股票', 'Canadian equities'], family: 'stock',
    pattern: /^[A-Z0-9][A-Z0-9-]{0,13}\.(TO|V)$/,
    clock: clock('America/Toronto', TSX_HOLIDAYS, ['09:30', '16:00']),
    symbols: [['RY.TO', 'Royal Bank of Canada'], ['SHOP.TO', 'Shopify'], ['TD.TO', 'Toronto-Dominion Bank'], ['ENB.TO', 'Enbridge']],
  },
  {
    region: 'au', name: ['澳大利亚股票', 'Australian equities'], family: 'stock',
    pattern: /^[A-Z0-9]{2,8}\.AX$/,
    clock: clock('Australia/Sydney', ASX_HOLIDAYS, ['10:00', '16:00']),
    symbols: [['BHP.AX', 'BHP Group'], ['CBA.AX', 'Commonwealth Bank'], ['CSL.AX', 'CSL'], ['RIO.AX', 'Rio Tinto']],
  },
  {
    region: 'uk', name: ['英国股票', 'UK equities'], family: 'stock',
    pattern: /^[A-Z0-9][A-Z0-9-]{0,11}\.L$/,
    clock: clock('Europe/London', LSE_HOLIDAYS, ['08:00', '16:30']),
    symbols: [['SHEL.L', 'Shell'], ['AZN.L', 'AstraZeneca'], ['HSBA.L', 'HSBC'], ['ULVR.L', 'Unilever']],
  },
  {
    region: 'sg', name: ['新加坡股票', 'Singapore equities'], family: 'stock',
    pattern: /^[A-Z0-9]{1,8}\.SI$/,
    clock: clock('Asia/Singapore', SGX_HOLIDAYS, ['09:00', '12:00'], ['13:00', '17:00']),
    symbols: [['D05.SI', 'DBS Group'], ['O39.SI', 'OCBC'], ['U11.SI', 'United Overseas Bank'], ['Z74.SI', 'Singtel']],
  },
  {
    region: 'br', name: ['巴西股票', 'Brazilian equities'], family: 'stock',
    pattern: /^[A-Z0-9]{4}\d{1,2}\.SA$/,
    clock: clock('America/Sao_Paulo', B3_HOLIDAYS, ['10:00', '17:55']),
    symbols: [['PETR4.SA', 'Petrobras'], ['VALE3.SA', 'Vale'], ['ITUB4.SA', 'Itaú Unibanco'], ['BBDC4.SA', 'Bradesco']],
  },
  {
    region: 'ch', name: ['瑞士股票', 'Swiss equities'], family: 'stock',
    pattern: /^[A-Z0-9][A-Z0-9-]{0,11}\.SW$/,
    clock: clock('Europe/Zurich', SIX_HOLIDAYS, ['09:00', '17:30']),
    symbols: [['NESN.SW', 'Nestlé'], ['ROG.SW', 'Roche'], ['NOVN.SW', 'Novartis'], ['UBSG.SW', 'UBS Group']],
  },
  {
    region: 'fx', name: ['外汇', 'FX'], family: 'fx', pattern: /^[A-Z]{3}(?:[A-Z]{3})?=X$/,
    clock: clock('UTC', [], ['00:00', '24:00']),
    symbols: ['EURUSD', 'GBPUSD', 'USDJPY', 'USDCNY', 'USDCNH', 'USDHKD', 'AUDUSD', 'USDCAD', 'USDCHF', 'EURJPY']
      .map((pair) => [pair + '=X', pair.slice(0, 3) + '/' + pair.slice(3)]),
  },
  {
    region: 'crypto', name: ['加密货币', 'Crypto'], family: 'spot', pattern: /^[A-Z0-9]{2,14}-[A-Z]{3,5}$/,
    symbols: [['BTC-USD', 'Bitcoin'], ['ETH-USD', 'Ethereum'], ['SOL-USD', 'Solana'], ['BNB-USD', 'BNB'],
      ['XRP-USD', 'XRP'], ['DOGE-USD', 'Dogecoin'], ['BTC-EUR', 'Bitcoin (EUR)']],
  },
];

/** 只提供目录、报价、推送和历史，避免套用美国的交易时钟或模拟盘规则。 */
export function additionalMarkets(): VenueManifest[] {
  return markets.map(({ region, family, name, pattern, clock, symbols }) => {
    const symbolOf = (raw: string) => {
      const ticker = raw.trim().toUpperCase();
      return pattern.test(ticker) ? ticker : undefined;
    };
    const assetClass = family === 'stock' ? 'equity' : family === 'fx' ? 'fx' : 'crypto';
    const rows: SymbolRow[] = symbols.map(([ticker, description]) => {
      const [base, quote] = family === 'spot' ? ticker.split('-') : family === 'fx' ? description.split('/') : [];
      return { ticker, description, type: assetClass, base, quote };
    });
    const display = { zh: 'Yahoo ' + name[0], en: 'Yahoo ' + name[1] };
    return {
      id: 'yahoo.' + region, display, assetClass, marketType: family,
      description: { zh: name[0] + '批量报价与分钟至月线', en: name[1] + ' quotes and intraday to monthly candles' },
      defaultInstrument: { ticker: rows[0]!.ticker, market: family, region },
      markets: [{ family, display, symbols: { matches: (raw: string) => !!symbolOf(raw) }, clock }],
      facets: {
        catalog: staticCatalog(rows, '2026-12-27'),
        ...yahooQuotes(symbolOf, family),
        history: chartHistory(region, symbolOf, { planes: { [family]: family === 'stock' ? 'stock:' + region : family + ':yahoo' } }),
      },
    };
  });
}
