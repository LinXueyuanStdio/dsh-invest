export const periods = ['f1', 'w', 'f5', 'f20', 'f60', 'y1', 'y3', 'y5'] as const;
export type Period = typeof periods[number];
// 交易所的 ETF 类型是上市方式，无法用来判行业。简称只做主题归组，未知的保留为其他。
const themes = [
  ['cash', /货币|快线|快钱|添利宝|日利|添益|快取/],
  ['bonds', /债|信用|政金|短融|城投|存单|国开|科创AAA/],
  ['resources', /黄金|上海金|^金ETF|有色|金属|稀土|矿业|资源|白银|豆粕/],
  ['energy', /能源|煤炭|石油|油气|光伏|电池|电网设备|储能|电力|碳中和/],
  ['health', /医|药|生物|健康/],
  ['finance', /金融|非银|银行|证券|券商|保险|地产/],
  ['consumer', /消费|食品|酒|旅游|家电|农业|养殖|畜牧/],
  ['tech', /科技|通信|芯片|半导|卫星|算力|集成电路|电子|软件|计算机|智能|互联|游戏|传媒|数据|云计|AI|5G/i],
  ['industry', /制造|工业|机器人|军工|机械|航空|航天|汽车|装备/],
  ['style', /红利|价值|低波|成长|质量|基本面|策略|现金流|股息|等权|动量/],
  ['broad', /^(?:HS|ZZ)?(?:50|180|300|500|800|1000|2000)(?:ETF|基金|指基)|^(?:华夏|天弘|广发|易方达|嘉实|南方)300$|综指|道琼斯|沪深|上证|中证(50|100|200|500|800|1000|2000|A)|创业板|科创|A(50|100|500)|纳指|纳斯达克|恒生|标普|日经|深证|深成|北证|全指/],
] as const;

export function themeOf(name: string) {
  return themes.find(([, pattern]) => pattern.test(name))?.[0] ?? 'other';
}

export const FLOW_SOURCE = 'market:etf-flow-panel';
export const FLOW_SCENE = 'market:etf-flow';

export interface FlowRow {
  code: string;
  name: string;
  shares: number;
  nav: number | null;
  /** 与 periods 同序，已折算到期末口径的亿份。 */
  bases: (number | null)[];
  /** 与 periods 同序的位图，标记换手率推算的基期。 */
  estimated?: number;
}

export interface FlowSeries {
  dates: string[];
  total: (number | null)[];
  cats: Record<string, (number | null)[]>;
  coverage: number[];
  szCount: number[];
  szEligible: number[];
  estimatedCount: number[];
  sh: (number | null)[];
  sz: (number | null)[];
  /** 仅已知份额的分类合计。 */
  reported: Record<string, (number | null)[]>;
  prices: Record<string, (number | null)[]>;
}

export interface FlowPanel {
  date: string;
  szDate: string | null;
  szSource: 'szse' | 'tencent' | null;
  since: (string | null)[];
  rows: FlowRow[];
  daily: FlowSeries;
  weekly: FlowSeries;
  quarterly: FlowSeries;
  step: 5 | 20 | 60;
  /** 已有份额截面的日期数 / 计划回填日期数。 */
  loaded: number;
  planned: number;
  szLoaded?: number;
  navLoaded?: number;
  navPlanned: number;
  updating?: boolean;
  stale: boolean;
}
