/**
 * 五个 history-only venue 的静态蓝筹目录。
 *
 * 这些 venue 只服务行情页的 K 线，上游没有「列出这些指数/板块/港美股」的目录端点。
 * 这里放一份**写死的蓝筹种子**，不是全市场 —— 新增行必须仍能通过该 venue 的
 * `symbols.matches`，否则搜索里会出现一只点开必然 not-covered 的标的。
 *
 * @module dsh-invest-provider-eastmoney/host/static-catalog
 */

import type { CatalogFacet, EgressPort, MarketKey, SymbolRow } from 'dsh-invest';

interface StaticSymbol {
  readonly ticker: string;
  readonly description: string;
  readonly type: 'equity' | 'index' | 'etf';
}

/** 只有这五个 venue 有静态目录；其余 id 一律抛错。 */
export type EastmoneyStaticCatalogVenue =
  | 'eastmoney.index'
  | 'eastmoney.board'
  | 'eastmoney.world'
  | 'eastmoney.hk.stock'
  | 'eastmoney.us.stock';

/** 沪深指数（`eastmoney.index`）。 */
const INDEX: readonly StaticSymbol[] = [
  { ticker: '000001', description: '上证指数', type: 'index' },
  { ticker: '399001', description: '深证成指', type: 'index' },
  { ticker: '399006', description: '创业板指', type: 'index' },
  { ticker: '000688', description: '科创50', type: 'index' },
  { ticker: '000680', description: '科创综指', type: 'index' },
  { ticker: '000300', description: '沪深300', type: 'index' },
  { ticker: '000016', description: '上证50', type: 'index' },
  { ticker: '000905', description: '中证500', type: 'index' },
  { ticker: '000852', description: '中证1000', type: 'index' },
  { ticker: '399330', description: '深证100', type: 'index' },
  { ticker: '399005', description: '中小100', type: 'index' },
  { ticker: '399673', description: '创业板50', type: 'index' },
  { ticker: '899050', description: '北证50', type: 'index' },
];

/** 板块（`eastmoney.board`）：只收录已核实的代码，不猜。 */
const BOARD: readonly StaticSymbol[] = [
  { ticker: 'BK0473', description: '证券', type: 'index' },
  { ticker: 'BK0474', description: '保险', type: 'index' },
  { ticker: 'BK0475', description: '银行', type: 'index' },
  { ticker: 'BK0476', description: '装修建材', type: 'index' },
  { ticker: 'BK0478', description: '酿酒行业', type: 'index' },
  { ticker: 'BK0816', description: '人工智能', type: 'index' },
  { ticker: 'BK0896', description: '白酒', type: 'index' },
];

/** 全球指数（`eastmoney.world`）。 */
const WORLD: readonly StaticSymbol[] = [
  { ticker: 'HSI', description: '恒生指数', type: 'index' },
  { ticker: 'HSCEI', description: '国企指数', type: 'index' },
  { ticker: 'N225', description: '日经225', type: 'index' },
  { ticker: 'FTSE', description: '英国富时100', type: 'index' },
  { ticker: 'GDAXI', description: '德国DAX', type: 'index' },
  { ticker: 'FCHI', description: '法国CAC40', type: 'index' },
  { ticker: 'DJIA', description: '道琼斯', type: 'index' },
  { ticker: 'IXIC', description: '纳斯达克综合', type: 'index' },
  { ticker: 'SPX', description: '标普500', type: 'index' },
];

/** 港股（`eastmoney.hk.stock`）：裸 5 位。 */
const HK: readonly StaticSymbol[] = [
  { ticker: '00700', description: '腾讯控股', type: 'equity' },
  { ticker: '09988', description: '阿里巴巴-W', type: 'equity' },
  { ticker: '03690', description: '美团-W', type: 'equity' },
  { ticker: '01810', description: '小米集团-W', type: 'equity' },
  { ticker: '09618', description: '京东集团-SW', type: 'equity' },
  { ticker: '01024', description: '快手-W', type: 'equity' },
  { ticker: '09888', description: '百度集团-SW', type: 'equity' },
  { ticker: '09999', description: '网易-S', type: 'equity' },
  { ticker: '01211', description: '比亚迪股份', type: 'equity' },
  { ticker: '02015', description: '理想汽车-W', type: 'equity' },
  { ticker: '09868', description: '小鹏汽车-W', type: 'equity' },
  { ticker: '09866', description: '蔚来-SW', type: 'equity' },
  { ticker: '00388', description: '香港交易所', type: 'equity' },
  { ticker: '00005', description: '汇丰控股', type: 'equity' },
  { ticker: '00011', description: '恒生银行', type: 'equity' },
  { ticker: '02388', description: '中银香港', type: 'equity' },
  { ticker: '00941', description: '中国移动', type: 'equity' },
  { ticker: '00762', description: '中国联通', type: 'equity' },
  { ticker: '00728', description: '中国电信', type: 'equity' },
  { ticker: '00883', description: '中国海洋石油', type: 'equity' },
  { ticker: '00857', description: '中国石油股份', type: 'equity' },
  { ticker: '00386', description: '中国石油化工股份', type: 'equity' },
  { ticker: '01088', description: '中国神华', type: 'equity' },
  { ticker: '03988', description: '中国银行', type: 'equity' },
  { ticker: '00939', description: '建设银行', type: 'equity' },
  { ticker: '01398', description: '工商银行', type: 'equity' },
  { ticker: '03968', description: '招商银行', type: 'equity' },
  { ticker: '02318', description: '中国平安', type: 'equity' },
  { ticker: '02628', description: '中国人寿', type: 'equity' },
  { ticker: '01299', description: '友邦保险', type: 'equity' },
  { ticker: '00001', description: '长和', type: 'equity' },
  { ticker: '00002', description: '中电控股', type: 'equity' },
  { ticker: '00003', description: '香港中华煤气', type: 'equity' },
  { ticker: '00006', description: '电能实业', type: 'equity' },
  { ticker: '00016', description: '新鸿基地产', type: 'equity' },
  { ticker: '00017', description: '新世界发展', type: 'equity' },
  { ticker: '00027', description: '银河娱乐', type: 'equity' },
  { ticker: '01928', description: '金沙中国有限公司', type: 'equity' },
  { ticker: '00291', description: '华润啤酒', type: 'equity' },
  { ticker: '02319', description: '蒙牛乳业', type: 'equity' },
  { ticker: '00267', description: '中信股份', type: 'equity' },
  { ticker: '02020', description: '安踏体育', type: 'equity' },
  { ticker: '02331', description: '李宁', type: 'equity' },
  { ticker: '00968', description: '信义光能', type: 'equity' },
  { ticker: '00981', description: '中芯国际', type: 'equity' },
  { ticker: '01347', description: '华虹半导体', type: 'equity' },
  { ticker: '02382', description: '舜宇光学科技', type: 'equity' },
  { ticker: '03888', description: '金山软件', type: 'equity' },
  { ticker: '06060', description: '众安在线', type: 'equity' },
];

/** 美股（`eastmoney.us.stock`）。 */
const US: readonly StaticSymbol[] = [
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
  { ticker: 'MCD', description: "McDonald's", type: 'equity' },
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

const SEEDS: Readonly<Record<EastmoneyStaticCatalogVenue, readonly StaticSymbol[]>> = {
  'eastmoney.index': INDEX,
  'eastmoney.board': BOARD,
  'eastmoney.world': WORLD,
  'eastmoney.hk.stock': HK,
  'eastmoney.us.stock': US,
};

/**
 * 造一个纯静态目录切面。
 *
 * 未知 venue 抛错而不是回空表：静默少一份目录会让「搜索里为什么没有」变成一个
 * 更难查的问题。
 * @param venue - 五个 history-only venue 之一。
 * @returns 不读 `port`、不发请求的目录切面。
 */
export function eastmoneyStaticCatalogFacet(venue: EastmoneyStaticCatalogVenue): CatalogFacet {
  const seed: readonly StaticSymbol[] | undefined =
    (SEEDS as Readonly<Record<string, readonly StaticSymbol[] | undefined>>)[venue];
  if (seed === undefined) throw new Error(`东方财富没有为 ${venue} 准备静态目录。`);
  const rows: readonly SymbolRow[] = seed.map(({ ticker, description, type }) => ({
    ticker,
    description,
    type,
  }));
  return {
    caps: { names: true, static: true },
    async list(_market: MarketKey, _port: EgressPort): Promise<readonly SymbolRow[]> {
      return rows;
    },
  };
}
