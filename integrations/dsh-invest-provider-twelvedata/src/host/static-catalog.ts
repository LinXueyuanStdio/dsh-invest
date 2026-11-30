/**
 * 静态标的目录：美股蓝筹种子。
 *
 * 选择器要的是一份能点开的蓝筹清单，而不是全市场名录；所以这里刻意不打网络、
 * 不读设置，也不假装有全市场目录 —— 它是种子，不是上游全集。
 *
 * @module dsh-invest-provider-twelvedata/host/static-catalog
 */
import type { CatalogFacet, EgressPort, MarketKey, SymbolRow } from 'dsh-invest';

interface StaticSymbol {
  readonly ticker: string;
  readonly description: string;
  readonly type: 'equity' | 'index' | 'etf';
}

/** 蓝筹种子，不是全市场。 */
const SEED: readonly StaticSymbol[] = [
  { ticker: 'AAPL', description: 'Apple', type: 'equity' },
  { ticker: 'MSFT', description: 'Microsoft', type: 'equity' },
  { ticker: 'NVDA', description: 'NVIDIA', type: 'equity' },
  { ticker: 'AMZN', description: 'Amazon', type: 'equity' },
  { ticker: 'GOOGL', description: 'Alphabet (Class A)', type: 'equity' },
  { ticker: 'GOOG', description: 'Alphabet (Class C)', type: 'equity' },
  { ticker: 'META', description: 'Meta Platforms', type: 'equity' },
  { ticker: 'TSLA', description: 'Tesla', type: 'equity' },
  { ticker: 'BRK.B', description: 'Berkshire Hathaway (Class B)', type: 'equity' },
  { ticker: 'JPM', description: 'JPMorgan Chase', type: 'equity' },
  { ticker: 'V', description: 'Visa', type: 'equity' },
  { ticker: 'MA', description: 'Mastercard', type: 'equity' },
  { ticker: 'UNH', description: 'UnitedHealth', type: 'equity' },
  { ticker: 'XOM', description: 'Exxon Mobil', type: 'equity' },
  { ticker: 'JNJ', description: 'Johnson & Johnson', type: 'equity' },
  { ticker: 'WMT', description: 'Walmart', type: 'equity' },
  { ticker: 'PG', description: 'Procter & Gamble', type: 'equity' },
  { ticker: 'HD', description: 'Home Depot', type: 'equity' },
  { ticker: 'CVX', description: 'Chevron', type: 'equity' },
  { ticker: 'MRK', description: 'Merck', type: 'equity' },
  { ticker: 'ABBV', description: 'AbbVie', type: 'equity' },
  { ticker: 'KO', description: 'Coca-Cola', type: 'equity' },
  { ticker: 'PEP', description: 'PepsiCo', type: 'equity' },
  { ticker: 'COST', description: 'Costco', type: 'equity' },
  { ticker: 'AVGO', description: 'Broadcom', type: 'equity' },
  { ticker: 'LLY', description: 'Eli Lilly', type: 'equity' },
  { ticker: 'ADBE', description: 'Adobe', type: 'equity' },
  { ticker: 'CRM', description: 'Salesforce', type: 'equity' },
  { ticker: 'NFLX', description: 'Netflix', type: 'equity' },
  { ticker: 'AMD', description: 'Advanced Micro Devices', type: 'equity' },
  { ticker: 'INTC', description: 'Intel', type: 'equity' },
  { ticker: 'CSCO', description: 'Cisco', type: 'equity' },
  { ticker: 'ORCL', description: 'Oracle', type: 'equity' },
  { ticker: 'QCOM', description: 'Qualcomm', type: 'equity' },
  { ticker: 'TXN', description: 'Texas Instruments', type: 'equity' },
  { ticker: 'DIS', description: 'Walt Disney', type: 'equity' },
  { ticker: 'BA', description: 'Boeing', type: 'equity' },
  { ticker: 'CAT', description: 'Caterpillar', type: 'equity' },
  { ticker: 'GS', description: 'Goldman Sachs', type: 'equity' },
  { ticker: 'MS', description: 'Morgan Stanley', type: 'equity' },
  { ticker: 'PFE', description: 'Pfizer', type: 'equity' },
  { ticker: 'TMO', description: 'Thermo Fisher', type: 'equity' },
  { ticker: 'ABT', description: 'Abbott', type: 'equity' },
  { ticker: 'NKE', description: 'Nike', type: 'equity' },
  { ticker: 'MCD', description: 'McDonald\'s', type: 'equity' },
  { ticker: 'WFC', description: 'Wells Fargo', type: 'equity' },
  { ticker: 'BAC', description: 'Bank of America', type: 'equity' },
  { ticker: 'IBM', description: 'IBM', type: 'equity' },
  { ticker: 'GE', description: 'GE Aerospace', type: 'equity' },
  { ticker: 'F', description: 'Ford', type: 'equity' },
  { ticker: 'BABA', description: 'Alibaba', type: 'equity' },
  { ticker: 'PDD', description: 'PDD Holdings', type: 'equity' },
  { ticker: 'JD', description: 'JD.com', type: 'equity' },
  { ticker: 'NIO', description: 'NIO', type: 'equity' },
  { ticker: 'BIDU', description: 'Baidu', type: 'equity' },
  { ticker: 'TCOM', description: 'Trip.com', type: 'equity' },
  { ticker: 'LI', description: 'Li Auto', type: 'equity' },
  { ticker: 'XPEV', description: 'XPeng', type: 'equity' },
  { ticker: 'BEKE', description: 'KE Holdings', type: 'equity' },
  { ticker: 'UBER', description: 'Uber', type: 'equity' },
  { ticker: 'PLTR', description: 'Palantir', type: 'equity' },
  { ticker: 'COIN', description: 'Coinbase', type: 'equity' },
  { ticker: 'MSTR', description: 'MicroStrategy', type: 'equity' },
];

export function twelveCatalogFacet(seed: readonly StaticSymbol[] = SEED): CatalogFacet {
  const rows: readonly SymbolRow[] = seed.map(({ ticker, description, type }) => ({ ticker, description, type }));
  return {
    // 目录行带展示名：湖里只有代码，没有名字的源在选标的列表里只剩 ticker。
    caps: { names: true, static: true },
    async list(_market: MarketKey, _port: EgressPort): Promise<readonly SymbolRow[]> {
      return rows;
    },
  };
}
