/**
 * Yahoo 三个 venue 的静态标的目录。
 *
 * Yahoo 的图表接口只回答「这个符号的 K 线」，没有可用的目录端点，所以这里是一份
 * **蓝筹种子、不是全市场**：只决定选择器里能搜到哪些标的，不影响 K 线（手写
 * `VENUE:TICKER` 仍然通）。扩列表往对应市场的种子表里加一行即可。
 *
 * 行里的 ticker 一律是 Yahoo 自己的写法（`BRK-B` / `0700.HK` / `600519.SS`），
 * 与 `symbols.matches` 用的是同一套语法。
 *
 * @module dsh-invest-provider-yahoo/host/static-catalog
 */

import type { CatalogFacet, SymbolRow } from 'dsh-invest';
import type { YahooMarket } from '../shared/descriptor.ts';

interface StaticSymbol {
  readonly ticker: string;
  readonly description: string;
  readonly type: 'equity' | 'index' | 'etf';
}

/** 美股蓝筹；`BRK.B` 按 Yahoo 写法写成 `BRK-B`。 */
const US_SEED: readonly StaticSymbol[] = [
  { ticker: 'AAPL', description: 'Apple', type: 'equity' },
  { ticker: 'MSFT', description: 'Microsoft', type: 'equity' },
  { ticker: 'NVDA', description: 'NVIDIA', type: 'equity' },
  { ticker: 'AMZN', description: 'Amazon', type: 'equity' },
  { ticker: 'GOOGL', description: 'Alphabet (Class A)', type: 'equity' },
  { ticker: 'GOOG', description: 'Alphabet (Class C)', type: 'equity' },
  { ticker: 'META', description: 'Meta Platforms', type: 'equity' },
  { ticker: 'TSLA', description: 'Tesla', type: 'equity' },
  { ticker: 'BRK-B', description: 'Berkshire Hathaway (Class B)', type: 'equity' },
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

/** 港股蓝筹；Yahoo 用去掉一位前导零的 4 位代码 + `.HK`。 */
const HK_SEED: readonly StaticSymbol[] = [
  { ticker: '0700.HK', description: '腾讯控股', type: 'equity' },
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
  { ticker: '0388.HK', description: '香港交易所', type: 'equity' },
  { ticker: '0005.HK', description: '汇丰控股', type: 'equity' },
  { ticker: '0011.HK', description: '恒生银行', type: 'equity' },
  { ticker: '2388.HK', description: '中银香港', type: 'equity' },
  { ticker: '0941.HK', description: '中国移动', type: 'equity' },
  { ticker: '0762.HK', description: '中国联通', type: 'equity' },
  { ticker: '0728.HK', description: '中国电信', type: 'equity' },
  { ticker: '0883.HK', description: '中国海洋石油', type: 'equity' },
  { ticker: '0857.HK', description: '中国石油股份', type: 'equity' },
  { ticker: '0386.HK', description: '中国石油化工股份', type: 'equity' },
  { ticker: '1088.HK', description: '中国神华', type: 'equity' },
  { ticker: '3988.HK', description: '中国银行', type: 'equity' },
  { ticker: '0939.HK', description: '建设银行', type: 'equity' },
  { ticker: '1398.HK', description: '工商银行', type: 'equity' },
  { ticker: '3968.HK', description: '招商银行', type: 'equity' },
  { ticker: '2318.HK', description: '中国平安', type: 'equity' },
  { ticker: '2628.HK', description: '中国人寿', type: 'equity' },
  { ticker: '1299.HK', description: '友邦保险', type: 'equity' },
  { ticker: '0001.HK', description: '长和', type: 'equity' },
  { ticker: '0002.HK', description: '中电控股', type: 'equity' },
  { ticker: '0003.HK', description: '香港中华煤气', type: 'equity' },
  { ticker: '0006.HK', description: '电能实业', type: 'equity' },
  { ticker: '0016.HK', description: '新鸿基地产', type: 'equity' },
  { ticker: '0017.HK', description: '新世界发展', type: 'equity' },
  { ticker: '0027.HK', description: '银河娱乐', type: 'equity' },
  { ticker: '1928.HK', description: '金沙中国有限公司', type: 'equity' },
  { ticker: '0291.HK', description: '华润啤酒', type: 'equity' },
  { ticker: '2319.HK', description: '蒙牛乳业', type: 'equity' },
  { ticker: '0267.HK', description: '中信股份', type: 'equity' },
  { ticker: '2020.HK', description: '安踏体育', type: 'equity' },
  { ticker: '2331.HK', description: '李宁', type: 'equity' },
  { ticker: '0968.HK', description: '信义光能', type: 'equity' },
  { ticker: '0981.HK', description: '中芯国际', type: 'equity' },
  { ticker: '1347.HK', description: '华虹半导体', type: 'equity' },
  { ticker: '2382.HK', description: '舜宇光学科技', type: 'equity' },
  { ticker: '3888.HK', description: '金山软件', type: 'equity' },
  { ticker: '6060.HK', description: '众安在线', type: 'equity' },
];

/** A 股蓝筹；沪市 `.SS`、深市 `.SZ`。 */
const CN_SEED: readonly StaticSymbol[] = [
  { ticker: '600519.SS', description: '贵州茅台', type: 'equity' },
  { ticker: '601318.SS', description: '中国平安', type: 'equity' },
  { ticker: '600036.SS', description: '招商银行', type: 'equity' },
  { ticker: '601398.SS', description: '工商银行', type: 'equity' },
  { ticker: '601857.SS', description: '中国石油', type: 'equity' },
  { ticker: '600028.SS', description: '中国石化', type: 'equity' },
  { ticker: '601988.SS', description: '中国银行', type: 'equity' },
  { ticker: '600900.SS', description: '长江电力', type: 'equity' },
  { ticker: '601088.SS', description: '中国神华', type: 'equity' },
  { ticker: '600276.SS', description: '恒瑞医药', type: 'equity' },
  { ticker: '600309.SS', description: '万华化学', type: 'equity' },
  { ticker: '601012.SS', description: '隆基绿能', type: 'equity' },
  { ticker: '600030.SS', description: '中信证券', type: 'equity' },
  { ticker: '601166.SS', description: '兴业银行', type: 'equity' },
  { ticker: '600887.SS', description: '伊利股份', type: 'equity' },
  { ticker: '601888.SS', description: '中国中免', type: 'equity' },
  { ticker: '600809.SS', description: '山西汾酒', type: 'equity' },
  { ticker: '603259.SS', description: '药明康德', type: 'equity' },
  { ticker: '603288.SS', description: '海天味业', type: 'equity' },
  { ticker: '601899.SS', description: '紫金矿业', type: 'equity' },
  { ticker: '601668.SS', description: '中国建筑', type: 'equity' },
  { ticker: '601628.SS', description: '中国人寿', type: 'equity' },
  { ticker: '600690.SS', description: '海尔智家', type: 'equity' },
  { ticker: '600050.SS', description: '中国联通', type: 'equity' },
  { ticker: '600104.SS', description: '上汽集团', type: 'equity' },
  { ticker: '601601.SS', description: '中国太保', type: 'equity' },
  { ticker: '601211.SS', description: '国泰君安', type: 'equity' },
  { ticker: '600438.SS', description: '通威股份', type: 'equity' },
  { ticker: '600048.SS', description: '保利发展', type: 'equity' },
  { ticker: '601919.SS', description: '中远海控', type: 'equity' },
  { ticker: '600585.SS', description: '海螺水泥', type: 'equity' },
  { ticker: '600745.SS', description: '闻泰科技', type: 'equity' },
  { ticker: '688981.SS', description: '中芯国际', type: 'equity' },
  { ticker: '688111.SS', description: '金山办公', type: 'equity' },
  { ticker: '688036.SS', description: '传音控股', type: 'equity' },
  { ticker: '688012.SS', description: '中微公司', type: 'equity' },
  { ticker: '688008.SS', description: '澜起科技', type: 'equity' },
  { ticker: '688169.SS', description: '石头科技', type: 'equity' },
  { ticker: '688599.SS', description: '天合光能', type: 'equity' },
  { ticker: '688303.SS', description: '大全能源', type: 'equity' },
  { ticker: '000001.SZ', description: '平安银行', type: 'equity' },
  { ticker: '000002.SZ', description: '万科A', type: 'equity' },
  { ticker: '000333.SZ', description: '美的集团', type: 'equity' },
  { ticker: '000651.SZ', description: '格力电器', type: 'equity' },
  { ticker: '000858.SZ', description: '五粮液', type: 'equity' },
  { ticker: '002415.SZ', description: '海康威视', type: 'equity' },
  { ticker: '002594.SZ', description: '比亚迪', type: 'equity' },
  { ticker: '300750.SZ', description: '宁德时代', type: 'equity' },
  { ticker: '300059.SZ', description: '东方财富', type: 'equity' },
  { ticker: '002714.SZ', description: '牧原股份', type: 'equity' },
  { ticker: '000725.SZ', description: '京东方A', type: 'equity' },
  { ticker: '002475.SZ', description: '立讯精密', type: 'equity' },
  { ticker: '002352.SZ', description: '顺丰控股', type: 'equity' },
  { ticker: '300124.SZ', description: '汇川技术', type: 'equity' },
  { ticker: '300015.SZ', description: '爱尔眼科', type: 'equity' },
  { ticker: '300760.SZ', description: '迈瑞医疗', type: 'equity' },
  { ticker: '002304.SZ', description: '洋河股份', type: 'equity' },
  { ticker: '000568.SZ', description: '泸州老窖', type: 'equity' },
  { ticker: '000063.SZ', description: '中兴通讯', type: 'equity' },
  { ticker: '002230.SZ', description: '科大讯飞', type: 'equity' },
  { ticker: '300274.SZ', description: '阳光电源', type: 'equity' },
  { ticker: '002460.SZ', description: '赣锋锂业', type: 'equity' },
  { ticker: '300014.SZ', description: '亿纬锂能', type: 'equity' },
  { ticker: '002049.SZ', description: '紫光国微', type: 'equity' },
  { ticker: '002241.SZ', description: '歌尔股份', type: 'equity' },
  { ticker: '002142.SZ', description: '宁波银行', type: 'equity' },
  { ticker: '000100.SZ', description: 'TCL科技', type: 'equity' },
  { ticker: '002027.SZ', description: '分众传媒', type: 'equity' },
  { ticker: '300308.SZ', description: '中际旭创', type: 'equity' },
  { ticker: '300502.SZ', description: '新易盛', type: 'equity' },
  { ticker: '002371.SZ', description: '北方华创', type: 'equity' },
  { ticker: '300347.SZ', description: '泰格医药', type: 'equity' },
  { ticker: '300408.SZ', description: '三环集团', type: 'equity' },
  { ticker: '002050.SZ', description: '三花智控', type: 'equity' },
];

const SEEDS: Readonly<Record<YahooMarket, readonly StaticSymbol[]>> = {
  us: US_SEED,
  hk: HK_SEED,
  cn: CN_SEED,
};

/**
 * 造某个市场的静态目录切面。
 * @param market - 这个 venue 的市场。
 * @returns `CatalogFacet`；`list` 只投影种子，不发请求。
 */
export function yahooCatalogFacet(market: YahooMarket): CatalogFacet {
  const rows: readonly SymbolRow[] = SEEDS[market].map(({ ticker, description, type }) => ({
    ticker,
    description,
    type,
  }));

  return {
    caps: { names: true, static: true },
    async list(_market, _port): Promise<readonly SymbolRow[]> {
      return rows;
    },
  };
}
