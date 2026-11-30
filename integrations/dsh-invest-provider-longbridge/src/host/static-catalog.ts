/**
 * 长桥的静态目录：港股 / 美股 / 新加坡蓝筹种子。
 *
 * 长桥没有公开的全量标的目录端点；`catalog` 只负责让这些标的进入搜索与图表
 * 选择器，不改变行情能力（K 线本来就按 `代码.市场` 取）。这是**种子列表，不是
 * 全市场**：需要扩列表时往 {@link SEED} 里加一行即可。
 *
 * 长桥写法不带前导零（港股 `700.HK`，不是 `00700.HK`），美股带 `.US`。
 *
 * @module dsh-invest-provider-longbridge/host/static-catalog
 */

import type { CatalogFacet, EgressPort, MarketKey, SymbolRow } from 'dsh-invest';

interface StaticSymbol {
  readonly ticker: string;
  readonly description: string;
  readonly type: 'equity' | 'index' | 'etf';
}

/** 港股 / 美股 / 新加坡蓝筹种子。 */
const SEED: readonly StaticSymbol[] = [
  // 港股
  { ticker: '700.HK', description: '腾讯控股', type: 'equity' },
  { ticker: '9988.HK', description: '阿里巴巴-W', type: 'equity' },
  { ticker: '3690.HK', description: '美团-W', type: 'equity' },
  { ticker: '1810.HK', description: '小米集团-W', type: 'equity' },
  { ticker: '9618.HK', description: '京东集团-SW', type: 'equity' },
  { ticker: '1024.HK', description: '快手-W', type: 'equity' },
  { ticker: '9888.HK', description: '百度集团-SW', type: 'equity' },
  { ticker: '9999.HK', description: '网易-S', type: 'equity' },
  { ticker: '1211.HK', description: '比亚迪股份', type: 'equity' },
  { ticker: '2015.HK', description: '理想汽车-W', type: 'equity' },
  { ticker: '9868.HK', description: '小鹏汽车-W', type: 'equity' },
  { ticker: '9866.HK', description: '蔚来-SW', type: 'equity' },
  { ticker: '388.HK', description: '香港交易所', type: 'equity' },
  { ticker: '5.HK', description: '汇丰控股', type: 'equity' },
  { ticker: '11.HK', description: '恒生银行', type: 'equity' },
  { ticker: '2388.HK', description: '中银香港', type: 'equity' },
  { ticker: '941.HK', description: '中国移动', type: 'equity' },
  { ticker: '762.HK', description: '中国联通', type: 'equity' },
  { ticker: '728.HK', description: '中国电信', type: 'equity' },
  { ticker: '883.HK', description: '中国海洋石油', type: 'equity' },
  { ticker: '857.HK', description: '中国石油股份', type: 'equity' },
  { ticker: '386.HK', description: '中国石油化工股份', type: 'equity' },
  { ticker: '1088.HK', description: '中国神华', type: 'equity' },
  { ticker: '3988.HK', description: '中国银行', type: 'equity' },
  { ticker: '939.HK', description: '建设银行', type: 'equity' },
  { ticker: '1398.HK', description: '工商银行', type: 'equity' },
  { ticker: '3968.HK', description: '招商银行', type: 'equity' },
  { ticker: '2318.HK', description: '中国平安', type: 'equity' },
  { ticker: '2628.HK', description: '中国人寿', type: 'equity' },
  { ticker: '1299.HK', description: '友邦保险', type: 'equity' },
  { ticker: '1.HK', description: '长和', type: 'equity' },
  { ticker: '2.HK', description: '中电控股', type: 'equity' },
  { ticker: '3.HK', description: '香港中华煤气', type: 'equity' },
  { ticker: '6.HK', description: '电能实业', type: 'equity' },
  { ticker: '16.HK', description: '新鸿基地产', type: 'equity' },
  { ticker: '17.HK', description: '新世界发展', type: 'equity' },
  { ticker: '27.HK', description: '银河娱乐', type: 'equity' },
  { ticker: '1928.HK', description: '金沙中国有限公司', type: 'equity' },
  { ticker: '291.HK', description: '华润啤酒', type: 'equity' },
  { ticker: '2319.HK', description: '蒙牛乳业', type: 'equity' },
  { ticker: '267.HK', description: '中信股份', type: 'equity' },
  { ticker: '2020.HK', description: '安踏体育', type: 'equity' },
  { ticker: '2331.HK', description: '李宁', type: 'equity' },
  { ticker: '968.HK', description: '信义光能', type: 'equity' },
  { ticker: '981.HK', description: '中芯国际', type: 'equity' },
  { ticker: '1347.HK', description: '华虹半导体', type: 'equity' },
  { ticker: '2382.HK', description: '舜宇光学科技', type: 'equity' },
  { ticker: '3888.HK', description: '金山软件', type: 'equity' },
  { ticker: '6060.HK', description: '众安在线', type: 'equity' },

  // 美股
  { ticker: 'AAPL.US', description: 'Apple', type: 'equity' },
  { ticker: 'MSFT.US', description: 'Microsoft', type: 'equity' },
  { ticker: 'NVDA.US', description: 'NVIDIA', type: 'equity' },
  { ticker: 'AMZN.US', description: 'Amazon', type: 'equity' },
  { ticker: 'GOOGL.US', description: 'Alphabet (Class A)', type: 'equity' },
  { ticker: 'GOOG.US', description: 'Alphabet (Class C)', type: 'equity' },
  { ticker: 'META.US', description: 'Meta Platforms', type: 'equity' },
  { ticker: 'TSLA.US', description: 'Tesla', type: 'equity' },
  { ticker: 'BRK.B.US', description: 'Berkshire Hathaway (Class B)', type: 'equity' },
  { ticker: 'JPM.US', description: 'JPMorgan Chase', type: 'equity' },
  { ticker: 'V.US', description: 'Visa', type: 'equity' },
  { ticker: 'MA.US', description: 'Mastercard', type: 'equity' },
  { ticker: 'UNH.US', description: 'UnitedHealth', type: 'equity' },
  { ticker: 'XOM.US', description: 'Exxon Mobil', type: 'equity' },
  { ticker: 'JNJ.US', description: 'Johnson & Johnson', type: 'equity' },
  { ticker: 'WMT.US', description: 'Walmart', type: 'equity' },
  { ticker: 'PG.US', description: 'Procter & Gamble', type: 'equity' },
  { ticker: 'HD.US', description: 'Home Depot', type: 'equity' },
  { ticker: 'CVX.US', description: 'Chevron', type: 'equity' },
  { ticker: 'MRK.US', description: 'Merck', type: 'equity' },
  { ticker: 'ABBV.US', description: 'AbbVie', type: 'equity' },
  { ticker: 'KO.US', description: 'Coca-Cola', type: 'equity' },
  { ticker: 'PEP.US', description: 'PepsiCo', type: 'equity' },
  { ticker: 'COST.US', description: 'Costco', type: 'equity' },
  { ticker: 'AVGO.US', description: 'Broadcom', type: 'equity' },
  { ticker: 'LLY.US', description: 'Eli Lilly', type: 'equity' },
  { ticker: 'ADBE.US', description: 'Adobe', type: 'equity' },
  { ticker: 'CRM.US', description: 'Salesforce', type: 'equity' },
  { ticker: 'NFLX.US', description: 'Netflix', type: 'equity' },
  { ticker: 'AMD.US', description: 'Advanced Micro Devices', type: 'equity' },
  { ticker: 'INTC.US', description: 'Intel', type: 'equity' },
  { ticker: 'CSCO.US', description: 'Cisco', type: 'equity' },
  { ticker: 'ORCL.US', description: 'Oracle', type: 'equity' },
  { ticker: 'QCOM.US', description: 'Qualcomm', type: 'equity' },
  { ticker: 'TXN.US', description: 'Texas Instruments', type: 'equity' },
  { ticker: 'DIS.US', description: 'Walt Disney', type: 'equity' },
  { ticker: 'BA.US', description: 'Boeing', type: 'equity' },
  { ticker: 'CAT.US', description: 'Caterpillar', type: 'equity' },
  { ticker: 'GS.US', description: 'Goldman Sachs', type: 'equity' },
  { ticker: 'MS.US', description: 'Morgan Stanley', type: 'equity' },
  { ticker: 'PFE.US', description: 'Pfizer', type: 'equity' },
  { ticker: 'TMO.US', description: 'Thermo Fisher', type: 'equity' },
  { ticker: 'ABT.US', description: 'Abbott', type: 'equity' },
  { ticker: 'NKE.US', description: 'Nike', type: 'equity' },
  { ticker: 'MCD.US', description: "McDonald's", type: 'equity' },
  { ticker: 'WFC.US', description: 'Wells Fargo', type: 'equity' },
  { ticker: 'BAC.US', description: 'Bank of America', type: 'equity' },
  { ticker: 'IBM.US', description: 'IBM', type: 'equity' },
  { ticker: 'GE.US', description: 'GE Aerospace', type: 'equity' },
  { ticker: 'F.US', description: 'Ford', type: 'equity' },
  { ticker: 'BABA.US', description: 'Alibaba', type: 'equity' },
  { ticker: 'PDD.US', description: 'PDD Holdings', type: 'equity' },
  { ticker: 'JD.US', description: 'JD.com', type: 'equity' },
  { ticker: 'NIO.US', description: 'NIO', type: 'equity' },
  { ticker: 'BIDU.US', description: 'Baidu', type: 'equity' },
  { ticker: 'TCOM.US', description: 'Trip.com', type: 'equity' },
  { ticker: 'LI.US', description: 'Li Auto', type: 'equity' },
  { ticker: 'XPEV.US', description: 'XPeng', type: 'equity' },
  { ticker: 'BEKE.US', description: 'KE Holdings', type: 'equity' },
  { ticker: 'UBER.US', description: 'Uber', type: 'equity' },
  { ticker: 'PLTR.US', description: 'Palantir', type: 'equity' },
  { ticker: 'COIN.US', description: 'Coinbase', type: 'equity' },
  { ticker: 'MSTR.US', description: 'MicroStrategy', type: 'equity' },

  // 新加坡
  { ticker: 'D05.SG', description: 'DBS Group Holdings', type: 'equity' },
  { ticker: 'O39.SG', description: 'Oversea-Chinese Banking', type: 'equity' },
  { ticker: 'U11.SG', description: 'United Overseas Bank', type: 'equity' },
  { ticker: 'Z74.SG', description: 'Singtel', type: 'equity' },
  { ticker: 'C6L.SG', description: 'Singapore Airlines', type: 'equity' },
  { ticker: 'S68.SG', description: 'Singapore Exchange', type: 'equity' },
  { ticker: 'A17U.SG', description: 'CapitaLand Ascendas REIT', type: 'equity' },
  { ticker: 'C38U.SG', description: 'CapitaLand Integrated Commercial Trust', type: 'equity' },
  { ticker: 'G13.SG', description: 'Genting Singapore', type: 'equity' },
  { ticker: 'BS6.SG', description: 'Yangzijiang Shipbuilding', type: 'equity' },
  { ticker: 'U96.SG', description: 'Sembcorp Industries', type: 'equity' },
  { ticker: 'F34.SG', description: 'Wilmar International', type: 'equity' },
];

/**
 * 目录切面：直接投影种子，不发请求。
 * @returns 静态 `CatalogFacet`。
 */
export function longbridgeCatalogFacet(): CatalogFacet {
  const rows: readonly SymbolRow[] = SEED.map(({ ticker, description, type }) => ({ ticker, description, type }));
  return {
    caps: { names: true, static: true },
    async list(_market: MarketKey, _port: EgressPort): Promise<readonly SymbolRow[]> {
      return rows;
    },
  };
}
