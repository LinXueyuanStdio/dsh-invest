/**
 * Yahoo 各股票市场的静态标的目录。
 *
 * Yahoo 的图表接口只回答「这个符号的 K 线」，没有可用的目录端点，所以这里是一份
 * 静态目录（美、港、A 股见 `seed.generated.ts`，其他市场只列代表股）。它只决定选择器里能搜到哪些标的，
 * 不影响 K 线（手写 `VENUE:TICKER` 仍然通）。名单更新时重新生成那个文件。
 *
 * 行里的 ticker 一律是 Yahoo 自己的写法（`BRK-B` / `0700.HK` / `600519.SS`），
 * 与 `symbols.matches` 用的是同一套语法。
 *
 * @module dsh-invest-provider-yahoo/host/static-catalog
 */

import type { CatalogFacet, SymbolRow } from 'dsh-invest';
import { CN_SEED, HK_SEED, US_SEED } from './seed.generated.ts';
import type { YahooMarket } from '../shared/descriptor.ts';

interface StaticSymbol {
  readonly ticker: string;
  readonly description: string;
  readonly type: 'equity' | 'index' | 'etf';
}

const SEEDS: Readonly<Record<YahooMarket, readonly StaticSymbol[]>> = {
  us: US_SEED,
  hk: HK_SEED,
  cn: CN_SEED,
  // 新市场先给一小组可搜到的蓝筹；完整名单等 Yahoo 目录端点或另行生成。
  jp: [
    { ticker: '3402.T', description: 'TORAY INDUSTRIES INC', type: 'equity' },
    { ticker: '3407.T', description: 'ASAHI KASEI CORP', type: 'equity' },
    { ticker: '3436.T', description: 'SUMCO CORPORATION', type: 'equity' },
    { ticker: '4005.T', description: 'SUMITOMO CHEMICAL COMPANY', type: 'equity' },
    { ticker: '4062.T', description: 'IBIDEN CO LTD', type: 'equity' },
    { ticker: '4063.T', description: 'SHIN-ETSU CHEMICAL CO', type: 'equity' },
    { ticker: '4186.T', description: 'TOKYO OHKA KOGYO CO', type: 'equity' },
    { ticker: '4188.T', description: 'MITSUBISHI CHEMICAL GROUP CORP', type: 'equity' },
    { ticker: '5301.T', description: 'TOKAI CARBON CO', type: 'equity' },
    { ticker: '5401.T', description: 'NIPPON STEEL CORPORATION', type: 'equity' },
    { ticker: '5706.T', description: 'MITSUI KINZOKU CO LTD', type: 'equity' },
    { ticker: '5713.T', description: 'SUMITOMO METAL MINING CO', type: 'equity' },
    { ticker: '5801.T', description: 'FURUKAWA ELECTRIC CO', type: 'equity' },
    { ticker: '5802.T', description: 'SUMITOMO ELECTRIC INDUSTRIES', type: 'equity' },
    { ticker: '6268.T', description: 'NABTESCO CORP', type: 'equity' },
    { ticker: '6324.T', description: 'HARMONIC DRIVE SYSTEMS', type: 'equity' },
    { ticker: '6471.T', description: 'NSK', type: 'equity' },
    { ticker: '6481.T', description: 'THK CO LTD', type: 'equity' },
    { ticker: '6501.T', description: 'HITACHI', type: 'equity' },
    { ticker: '6506.T', description: 'YASKAWA ELECTRIC CORP', type: 'equity' },
    { ticker: '6594.T', description: 'NIDEC CORPORATION', type: 'equity' },
    { ticker: '6645.T', description: 'OMRON CORP', type: 'equity' },
    { ticker: '6752.T', description: 'PANASONIC HOLDINGS CORP', type: 'equity' },
    { ticker: '6857.T', description: 'ADVANTEST CORP', type: 'equity' },
    { ticker: '6981.T', description: 'MURATA MANUFACTURING CO', type: 'equity' },
    { ticker: '7731.T', description: 'NIKON CORP', type: 'equity' },
    { ticker: '7751.T', description: 'CANON INC', type: 'equity' },
    { ticker: '7912.T', description: 'DAI NIPPON PRINTING CO', type: 'equity' },
    { ticker: '8035.T', description: 'TOKYO ELECTRON', type: 'equity' },
    { ticker: '7203.T', description: 'Toyota Motor', type: 'equity' },
    { ticker: '6758.T', description: 'Sony Group', type: 'equity' },
    { ticker: '9984.T', description: 'SoftBank Group', type: 'equity' },
    { ticker: '8306.T', description: 'Mitsubishi UFJ Financial', type: 'equity' },
    { ticker: '6861.T', description: 'Keyence', type: 'equity' },
  ],
  kr: [
    { ticker: '003670.KS', description: 'POSCO FUTURE M', type: 'equity' },
    { ticker: '006400.KS', description: 'SAMSUNG SDI CO.,LTD.', type: 'equity' },
    { ticker: '042700.KS', description: 'HANMISemi', type: 'equity' },
    { ticker: '096770.KS', description: 'SK Innovation', type: 'equity' },
    { ticker: '267260.KS', description: 'HD HYUNDAI ELECTRIC', type: 'equity' },
    { ticker: '005930.KS', description: 'Samsung Electronics', type: 'equity' },
    { ticker: '000660.KS', description: 'SK Hynix', type: 'equity' },
    { ticker: '373220.KS', description: 'LG Energy Solution', type: 'equity' },
    { ticker: '207940.KS', description: 'Samsung Biologics', type: 'equity' },
    { ticker: '005380.KS', description: 'Hyundai Motor', type: 'equity' },
  ],
  tw: [
    { ticker: '2049.TW', description: 'HIWIN TECHNOLOGIES CORP', type: 'equity' },
    { ticker: '2303.TW', description: 'UNITED MICRO ELECTRONICS', type: 'equity' },
    { ticker: '2308.TW', description: 'DELTA ELECTRONIC', type: 'equity' },
    { ticker: '2354.TW', description: 'FOXCONN TECH CO', type: 'equity' },
    { ticker: '2382.TW', description: 'QUANTA COMPUTER', type: 'equity' },
    { ticker: '2449.TW', description: 'KING YUAN ELECTRONICS CO', type: 'equity' },
    { ticker: '3037.TW', description: 'UNIMICRON TECHNOLOGY', type: 'equity' },
    { ticker: '3443.TW', description: 'GLOBAL UNICHIP CORP.', type: 'equity' },
    { ticker: '3711.TW', description: 'ASE TECHNOLOGY HOLDING CO LTD', type: 'equity' },
    { ticker: '5483.TWO', description: 'SINO-AMERICAN SILICON PRODUCTS', type: 'equity' },
    { ticker: '6488.TWO', description: 'GLOBALWAFERS CO LTD', type: 'equity' },
    { ticker: '8046.TW', description: 'NAN YA PRINTED CIRCUIT BOARD CO', type: 'equity' },
    { ticker: '2330.TW', description: 'Taiwan Semiconductor', type: 'equity' },
    { ticker: '2317.TW', description: 'Hon Hai Precision', type: 'equity' },
    { ticker: '2454.TW', description: 'MediaTek', type: 'equity' },
    { ticker: '2412.TW', description: 'Chunghwa Telecom', type: 'equity' },
    { ticker: '2881.TW', description: 'Fubon Financial', type: 'equity' },
  ],
  in: [
    { ticker: 'ADANIGREEN.NS', description: 'ADANI GREEN ENERGY LTD', type: 'equity' },
    { ticker: 'HINDALCO.NS', description: 'HINDALCO INDUSTRIES LTD', type: 'equity' },
    { ticker: 'KPIL.NS', description: 'KALPATARU PROJECT INT LTD', type: 'equity' },
    { ticker: 'LT.NS', description: 'LARSEN & TOUBRO LTD.', type: 'equity' },
    { ticker: 'POWERGRID.NS', description: 'POWER GRID CORP. LTD.', type: 'equity' },
    { ticker: 'TATAPOWER.NS', description: 'TATA POWER CO LTD', type: 'equity' },
    { ticker: 'RELIANCE.NS', description: 'Reliance Industries', type: 'equity' },
    { ticker: 'TCS.NS', description: 'Tata Consultancy Services', type: 'equity' },
    { ticker: 'INFY.NS', description: 'Infosys', type: 'equity' },
    { ticker: 'HDFCBANK.NS', description: 'HDFC Bank', type: 'equity' },
    { ticker: 'ICICIBANK.NS', description: 'ICICI Bank', type: 'equity' },
  ],
};

const INDEX_SEED: readonly StaticSymbol[] = [
  { ticker: '^GSPC', description: '标普500', type: 'index' },
  { ticker: '^DJI', description: '道琼斯', type: 'index' },
  { ticker: '^IXIC', description: '纳斯达克综合', type: 'index' },
  { ticker: '^RUT', description: '罗素2000', type: 'index' },
  { ticker: '^IRX', description: '美国 13 周国库券收益率', type: 'index' },
  { ticker: '^FVX', description: '美国 5 年期国债收益率', type: 'index' },
  { ticker: '^TNX', description: '美国 10 年期国债收益率', type: 'index' },
  { ticker: '^TYX', description: '美国 30 年期国债收益率', type: 'index' },
  { ticker: '^VIX', description: '波动率指数', type: 'index' },
];

const WORLD_INDEX_SEED: readonly StaticSymbol[] = [
  { ticker: 'N225.JP', description: '日经225', type: 'index' },
  { ticker: 'HSI.HK', description: '恒生指数', type: 'index' },
  { ticker: 'HSCEI.HK', description: '国企指数', type: 'index' },
  { ticker: 'FTSE.UK', description: '英国富时100', type: 'index' },
  { ticker: 'GDAXI.DE', description: '德国DAX', type: 'index' },
  { ticker: 'FCHI.FR', description: '法国CAC40', type: 'index' },
  { ticker: 'GSPC.US', description: '标普500', type: 'index' },
  { ticker: 'DJI.US', description: '道琼斯', type: 'index' },
  { ticker: 'IXIC.US', description: '纳斯达克综合', type: 'index' },
];

export function staticCatalog(seed: readonly SymbolRow[], staticRevision?: string): CatalogFacet {
  return {
    caps: { names: true, static: true, ...(staticRevision ? { staticRevision } : {}) },
    async list(_market, _port): Promise<readonly SymbolRow[]> {
      return seed;
    },
  };
}

/**
 * 造某个市场的静态目录切面。
 * @param market - 这个 venue 的市场。
 * @returns `CatalogFacet`；`list` 只投影种子，不发请求。
 */
export function yahooCatalogFacet(market: YahooMarket): CatalogFacet {
  // 新增或修订代表股时更新版本，让已有静态索引的安装也能收到变化。
  return staticCatalog(SEEDS[market], ['jp', 'kr', 'in', 'tw'].includes(market) ? '2026-12-26' : undefined);
}

/** 美股指数静态目录。 */
export function yahooIndexCatalogFacet(): CatalogFacet {
  return staticCatalog(INDEX_SEED, '2026-12-27');
}

/** 全球指数静态目录。 */
export function yahooWorldIndexCatalogFacet(): CatalogFacet {
  return staticCatalog(WORLD_INDEX_SEED);
}


// 同一交易时段的欧元区现货市场。目录是可查的代表股，历史读取也接受其它合规代码。
const euroShares = [
  ['ASML.AS', 'ASML Holding'], ['ASM.AS', 'ASM International'], ['BESI.AS', 'BE Semiconductor Industries'],
  ['SIE.DE', 'Siemens'], ['ENR.DE', 'Siemens Energy'], ['SHA0.DE', 'Schaeffler'],
  ['IFX.DE', 'Infineon Technologies'], ['WCH.DE', 'Wacker Chemie'], ['S92.DE', 'SMA Solar Technology'],
  ['BMW.DE', 'BMW'], ['VOW3.DE', 'Volkswagen'], ['MBG.DE', 'Mercedes-Benz Group'],
  ['SU.PA', 'Schneider Electric'], ['AI.PA', 'Air Liquide'], ['NEX.PA', 'Nexans'],
  ['STMPA.PA', 'STMicroelectronics'], ['PRY.MI', 'Prysmian'], ['ENEL.MI', 'Enel'], ['TRN.MI', 'Terna'],
  ['IBE.MC', 'Iberdrola'], ['ACX.MC', 'Acerinox'], ['UMI.BR', 'Umicore'],
] as const;

export function euroCatalogFacet(): CatalogFacet {
  return staticCatalog(euroShares.map(([ticker, description]) => ({ ticker, description, type: 'equity' })), '2026-12-26');
}
