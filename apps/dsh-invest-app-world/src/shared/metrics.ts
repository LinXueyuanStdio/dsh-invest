/**
 * 「世界」页的策展指标：十个议题、七十个指标。
 *
 * 这是界面层的策展，不是 World Bank 的指标全集。每个指标仍保留官方代码；
 * 搜索面板把完整的 WDI 目录（1498 条）也接进来，所以策展只负责第一眼的人类尺度。
 */

export type WorldLensId =
  | 'growth'
  | 'people'
  | 'health'
  | 'learning'
  | 'work'
  | 'food'
  | 'energy'
  | 'digital'
  | 'cities'
  | 'society';

/** 这一项指标通常怎么读：越高越好、越低越好，或只是中性描述。 */
export type MetricBetter = 'high' | 'low' | 'neutral';

/** 着色时的数值变换。总量与跨数量级的指标用对数，避免极值压平其它国家。 */
export type MetricScale = 'linear' | 'log';

/** 数值格式化单位。 */
export type MetricUnit =
  | 'usdCompact'
  | 'usdPerCapita'
  | 'people'
  | 'percent'
  | 'years'
  | 'decimal'
  | 'per1000'
  | 'per100k'
  | 'perMillion'
  | 'index'
  | 'co2PerCapita'
  | 'micrograms'
  | 'kgOil'
  | 'cubicMeters'
  | 'count';

export interface LocalizedMetricName {
  readonly zh: string;
  readonly en: string;
}

export interface CuratedMetric {
  /** World Bank 官方指标代码。 */
  readonly id: string;
  readonly name: LocalizedMetricName;
  readonly unit: MetricUnit;
  readonly better: MetricBetter;
  readonly scale: MetricScale;
  readonly lens: WorldLensId;
}

export type WorldLensIcon =
  | 'Coins'
  | 'Users'
  | 'HeartPulse'
  | 'GraduationCap'
  | 'Briefcase'
  | 'Wheat'
  | 'Leaf'
  | 'Wifi'
  | 'Building2'
  | 'Scale';

export interface WorldLens {
  readonly id: WorldLensId;
  readonly name: LocalizedMetricName;
  readonly blurb: LocalizedMetricName;
  readonly icon: WorldLensIcon;
  readonly metrics: readonly CuratedMetric[];
}

function metric(
  lens: WorldLensId,
  id: string,
  zh: string,
  en: string,
  unit: MetricUnit,
  better: MetricBetter,
  scale: MetricScale = 'linear',
): CuratedMetric {
  return { id, name: { zh, en }, unit, better, scale, lens };
}

const GROWTH: readonly CuratedMetric[] = [
  metric('growth', 'NY.GDP.MKTP.CD', '经济总量', 'GDP', 'usdCompact', 'high', 'log'),
  metric('growth', 'NY.GDP.PCAP.CD', '人均国内生产总值', 'GDP per capita', 'usdPerCapita', 'high', 'log'),
  metric('growth', 'NY.GDP.PCAP.PP.CD', '人均国内生产总值（购买力平价）', 'GDP per capita (PPP)', 'usdPerCapita', 'high', 'log'),
  metric('growth', 'NY.GDP.MKTP.KD.ZG', '国内生产总值增速', 'GDP growth', 'percent', 'high'),
  metric('growth', 'FP.CPI.TOTL.ZG', '通货膨胀率', 'Inflation', 'percent', 'low'),
  metric('growth', 'GC.DOD.TOTL.GD.ZS', '中央政府债务', 'Central government debt', 'percent', 'neutral'),
];

const PEOPLE: readonly CuratedMetric[] = [
  metric('people', 'SP.POP.TOTL', '人口', 'Population', 'people', 'neutral', 'log'),
  metric('people', 'SP.DYN.LE00.IN', '出生时预期寿命', 'Life expectancy at birth', 'years', 'high'),
  metric('people', 'SP.DYN.TFRT.IN', '总和生育率', 'Fertility rate', 'decimal', 'neutral'),
  metric('people', 'SP.POP.GROW', '人口年增速', 'Population growth', 'percent', 'neutral'),
  metric('people', 'SP.POP.65UP.TO.ZS', '65 岁及以上人口', 'Population aged 65+', 'percent', 'neutral'),
  metric('people', 'SP.POP.0014.TO.ZS', '14 岁及以下人口', 'Population aged 0–14', 'percent', 'neutral'),
];

const HEALTH: readonly CuratedMetric[] = [
  metric('health', 'SH.DYN.MORT', '5 岁以下儿童死亡率', 'Under-5 mortality', 'per1000', 'low', 'log'),
  metric('health', 'SH.STA.MMRT', '孕产妇死亡率', 'Maternal mortality', 'per100k', 'low', 'log'),
  metric('health', 'SH.XPD.CHEX.GD.ZS', '卫生健康支出占国内生产总值', 'Current health expenditure', 'percent', 'high'),
  metric('health', 'SH.MED.PHYS.ZS', '每千人口医生数', 'Physicians per 1,000 people', 'decimal', 'high', 'log'),
  metric('health', 'SH.IMM.MEAS', '麻疹疫苗接种率', 'Measles immunization', 'percent', 'high'),
  metric('health', 'SH.TBS.INCD', '结核病发病率', 'Tuberculosis incidence', 'per100k', 'low', 'log'),
  metric('health', 'SH.HIV.INCD.ZS', '艾滋病新发感染率', 'HIV incidence', 'per1000', 'low'),
  metric('health', 'SH.STA.BRTC.ZS', '专业助产覆盖', 'Births attended by skilled staff', 'percent', 'high'),
];

const LEARNING: readonly CuratedMetric[] = [
  metric('learning', 'SE.ADT.LITR.ZS', '成人识字率', 'Adult literacy', 'percent', 'high'),
  metric('learning', 'SE.SEC.ENRR', '中学入学率', 'Secondary enrollment', 'percent', 'high'),
  metric('learning', 'SE.TER.ENRR', '高等教育入学率', 'Tertiary enrollment', 'percent', 'high', 'log'),
  metric('learning', 'SE.XPD.TOTL.GD.ZS', '教育支出占国内生产总值', 'Education expenditure', 'percent', 'high'),
  metric('learning', 'GB.XPD.RSDV.GD.ZS', '研发投入占国内生产总值', 'Research and development spending', 'percent', 'high', 'log'),
  metric('learning', 'SP.POP.SCIE.RD.P6', '每百万人研发人员', 'Researchers in R&D', 'perMillion', 'high', 'log'),
  metric('learning', 'IP.JRN.ARTC.SC', '科技期刊论文', 'Scientific articles', 'count', 'high', 'log'),
];

const WORK: readonly CuratedMetric[] = [
  metric('work', 'SL.UEM.TOTL.ZS', '失业率', 'Unemployment', 'percent', 'low'),
  metric('work', 'SL.TLF.CACT.FE.ZS', '女性劳动参与率', 'Female labour force participation', 'percent', 'high'),
  metric('work', 'SL.TLF.CACT.ZS', '劳动参与率', 'Labour force participation', 'percent', 'high'),
  metric('work', 'NE.EXP.GNFS.ZS', '出口占国内生产总值', 'Exports', 'percent', 'neutral'),
  metric('work', 'GC.TAX.TOTL.GD.ZS', '税收占国内生产总值', 'Tax revenue', 'percent', 'neutral'),
  metric('work', 'BX.KLT.DINV.WD.GD.ZS', '外商直接投资净流入', 'FDI net inflows', 'percent', 'neutral'),
  metric('work', 'per_allsp.cov_pop_tot', '社会保护覆盖', 'Social protection coverage', 'percent', 'high'),
];

const FOOD: readonly CuratedMetric[] = [
  metric('food', 'SN.ITK.DEFC.ZS', '营养不足发生率', 'Undernourishment', 'percent', 'low'),
  metric('food', 'SN.ITK.MSFI.ZS', '中度或重度粮食不安全', 'Moderate or severe food insecurity', 'percent', 'low'),
  metric('food', 'SH.STA.MALN.ZS', '5 岁以下儿童低体重', 'Underweight children under 5', 'percent', 'low'),
  metric('food', 'AG.LND.AGRI.ZS', '农业用地', 'Agricultural land', 'percent', 'neutral'),
  metric('food', 'NV.AGR.TOTL.ZS', '农业增加值', 'Agriculture value added', 'percent', 'neutral'),
  metric('food', 'AG.PRD.FOOD.XD', '粮食生产指数', 'Food production index', 'index', 'high'),
];

const ENERGY: readonly CuratedMetric[] = [
  metric('energy', 'EG.ELC.ACCS.ZS', '通电率', 'Access to electricity', 'percent', 'high'),
  metric('energy', 'EG.FEC.RNEW.ZS', '可再生能源消费', 'Renewable energy consumption', 'percent', 'high'),
  metric('energy', 'EG.USE.PCAP.KG.OE', '人均能源消费', 'Energy use per capita', 'kgOil', 'neutral', 'log'),
  metric('energy', 'EN.GHG.CO2.PC.CE.AR5', '人均二氧化碳排放', 'CO₂ emissions per capita', 'co2PerCapita', 'low', 'log'),
  metric('energy', 'EN.ATM.PM25.MC.M3', 'PM2.5 年均浓度', 'PM2.5 exposure', 'micrograms', 'low', 'log'),
  metric('energy', 'AG.LND.FRST.ZS', '森林覆盖率', 'Forest area', 'percent', 'high'),
  metric('energy', 'ER.LND.PTLD.ZS', '陆地保护区', 'Terrestrial protected areas', 'percent', 'high'),
  metric('energy', 'ER.H2O.INTR.PC', '人均可再生淡水资源', 'Renewable freshwater per capita', 'cubicMeters', 'high', 'log'),
  metric('energy', 'ER.H2O.FWST.ZS', '淡水压力', 'Freshwater stress', 'percent', 'low'),
];

const DIGITAL: readonly CuratedMetric[] = [
  metric('digital', 'IT.NET.USER.ZS', '互联网普及率', 'Internet users', 'percent', 'high'),
  metric('digital', 'IT.CEL.SETS.P2', '每百人移动电话', 'Mobile subscriptions per 100', 'decimal', 'high'),
  metric('digital', 'IT.NET.BBND.P2', '每百人固定宽带', 'Fixed broadband per 100', 'decimal', 'high'),
  metric('digital', 'IT.NET.SECR.P6', '每百万人安全服务器', 'Secure Internet servers per million', 'perMillion', 'high', 'log'),
];

const CITIES: readonly CuratedMetric[] = [
  metric('cities', 'SP.URB.TOTL.IN.ZS', '城镇人口占比', 'Urban population', 'percent', 'neutral'),
  metric('cities', 'EN.POP.SLUM.UR.ZS', '贫民窟人口占比', 'Slum population', 'percent', 'low'),
  metric('cities', 'SH.H2O.BASW.ZS', '基础饮水服务', 'Basic drinking water', 'percent', 'high'),
  metric('cities', 'SH.STA.BASS.ZS', '基础卫生设施', 'Basic sanitation', 'percent', 'high'),
  metric('cities', 'SP.DYN.IMRT.IN', '婴儿死亡率', 'Infant mortality', 'per1000', 'low', 'log'),
  metric('cities', 'SH.STA.DIAB.ZS', '糖尿病患病率', 'Diabetes prevalence', 'percent', 'low'),
  metric('cities', 'SH.STA.SUIC.P5', '自杀死亡率', 'Suicide mortality', 'per100k', 'low'),
];

const SOCIETY: readonly CuratedMetric[] = [
  metric('society', 'SI.POV.DDAY', '每日 3 美元以下贫困人口', 'Poverty headcount at $3 a day', 'percent', 'low'),
  metric('society', 'SI.POV.GINI', '基尼系数', 'Gini index', 'decimal', 'low'),
  metric('society', 'SI.DST.10TH.10', '最高 10% 收入份额', 'Income share of top 10%', 'percent', 'low'),
  metric('society', 'SG.GEN.PARL.ZS', '女性议员比例', 'Women in parliament', 'percent', 'high'),
  metric('society', 'SG.VAW.1549.ZS', '亲密伴侣暴力', 'Intimate partner violence', 'percent', 'low'),
  metric('society', 'FX.OWN.TOTL.FE.ZS', '女性金融账户拥有率', 'Female account ownership', 'percent', 'high'),
  metric('society', 'GOV_WGI_RL_SC', '法治指数', 'Rule of law score', 'index', 'high'),
  metric('society', 'GOV_WGI_CC_SC', '腐败控制指数', 'Control of corruption score', 'index', 'high'),
  metric('society', 'GOV_WGI_GE_SC', '政府效能指数', 'Government effectiveness score', 'index', 'high'),
  metric('society', 'VC.IHR.PSRC.P5', '故意杀人率', 'Homicide rate', 'per100k', 'low'),
];

export const WORLD_LENSES: readonly WorldLens[] = [
  { id: 'growth', name: { zh: '财富与增长', en: 'Wealth & growth' }, blurb: { zh: '产出、价格与债务', en: 'Output, prices and debt' }, icon: 'Coins', metrics: GROWTH },
  { id: 'people', name: { zh: '人口与寿命', en: 'People & longevity' }, blurb: { zh: '一代人怎样变老', en: 'How a generation ages' }, icon: 'Users', metrics: PEOPLE },
  { id: 'health', name: { zh: '健康', en: 'Health' }, blurb: { zh: '寿命背后的医疗与疾病', en: 'Care and disease behind longevity' }, icon: 'HeartPulse', metrics: HEALTH },
  { id: 'learning', name: { zh: '知识与教育', en: 'Learning' }, blurb: { zh: '课堂、识字与研究', en: 'Classrooms, literacy and research' }, icon: 'GraduationCap', metrics: LEARNING },
  { id: 'work', name: { zh: '工作与机会', en: 'Work & opportunity' }, blurb: { zh: '谁在工作，收入从哪里来', en: 'Who works and where income comes from' }, icon: 'Briefcase', metrics: WORK },
  { id: 'food', name: { zh: '食物与土地', en: 'Food & land' }, blurb: { zh: '餐桌上还有多少缺口', en: 'Gaps left on the table' }, icon: 'Wheat', metrics: FOOD },
  { id: 'energy', name: { zh: '能源与气候', en: 'Energy & climate' }, blurb: { zh: '灯、森林、空气与水', en: 'Light, forests, air and water' }, icon: 'Leaf', metrics: ENERGY },
  { id: 'digital', name: { zh: '数字世界', en: 'Digital world' }, blurb: { zh: '连接的能力与代价', en: 'The reach and price of connection' }, icon: 'Wifi', metrics: DIGITAL },
  { id: 'cities', name: { zh: '生活与城市', en: 'Cities & daily life' }, blurb: { zh: '城市里的水、病与风险', en: 'Water, disease and risk in cities' }, icon: 'Building2', metrics: CITIES },
  { id: 'society', name: { zh: '平等与制度', en: 'Equality & institutions' }, blurb: { zh: '机会、声音与安全感', en: 'Opportunity, voice and safety' }, icon: 'Scale', metrics: SOCIETY },
];

export const CURATED_METRICS: readonly CuratedMetric[] = WORLD_LENSES.flatMap((lens) => lens.metrics);

const METRIC_BY_ID = new Map(CURATED_METRICS.map((one) => [one.id, one]));

/** 按官方代码取策展指标；未知返回 undefined。 */
export function curatedMetricOf(id: string): CuratedMetric | undefined {
  return METRIC_BY_ID.get(id);
}

/** 默认打开的指标：人均国内生产总值（现价美元）。 */
export const DEFAULT_METRIC_ID = 'NY.GDP.PCAP.CD';

/** 默认打开的议题。 */
export const DEFAULT_LENS_ID: WorldLensId = 'growth';

/** 一次可装载的国家档案（国家 × 指标 ≤ 12）。 */
export const PROFILE_METRIC_IDS: readonly string[] = [
  'NY.GDP.PCAP.PP.CD',
  'SP.DYN.LE00.IN',
  'SE.SEC.ENRR',
  'IT.NET.USER.ZS',
  'EG.ELC.ACCS.ZS',
  'SP.URB.TOTL.IN.ZS',
  'SH.DYN.MORT',
  'FP.CPI.TOTL.ZG',
  'SL.UEM.TOTL.ZS',
  'EN.GHG.CO2.PC.CE.AR5',
  'AG.LND.FRST.ZS',
  'SG.GEN.PARL.ZS',
];

/** 四组发展画像：每组三个指标，正好放进一次 12 条的 `worldbank:indicator` 读取。 */
export const PROFILE_GROUPS: readonly { readonly id: string; readonly name: LocalizedMetricName; readonly ids: readonly string[] }[] = [
  {
    id: 'economy',
    name: { zh: '经济与工作', en: 'Economy & work' },
    ids: ['NY.GDP.PCAP.PP.CD', 'FP.CPI.TOTL.ZG', 'SL.UEM.TOTL.ZS'],
  },
  {
    id: 'people',
    name: { zh: '人与健康', en: 'People & health' },
    ids: ['SP.DYN.LE00.IN', 'SE.SEC.ENRR', 'SH.DYN.MORT'],
  },
  {
    id: 'planet',
    name: { zh: '城市与地球', en: 'Cities & planet' },
    ids: ['SP.URB.TOTL.IN.ZS', 'EN.GHG.CO2.PC.CE.AR5', 'AG.LND.FRST.ZS'],
  },
  {
    id: 'institutions',
    name: { zh: '连接与制度', en: 'Connection & institutions' },
    ids: ['IT.NET.USER.ZS', 'EG.ELC.ACCS.ZS', 'SG.GEN.PARL.ZS'],
  },
];

/** 国家对比面板用的六个横向指标。 */
export const COMPARE_METRIC_IDS: readonly string[] = [
  'NY.GDP.PCAP.PP.CD',
  'SP.DYN.LE00.IN',
  'SE.SEC.ENRR',
  'IT.NET.USER.ZS',
  'EG.ELC.ACCS.ZS',
  'EN.GHG.CO2.PC.CE.AR5',
];

/** 顶部「世界脉搏」：世界银行 WLD 聚合的五个年度指标。 */
export const WORLD_PULSE_IDS: readonly string[] = [
  'NY.GDP.MKTP.CD',
  'NY.GDP.PCAP.CD',
  'SP.POP.TOTL',
  'SP.DYN.LE00.IN',
  'FP.CPI.TOTL.ZG',
];

/** 对国家档案与搜索结果的本地化查找。 */
export function metricNameOf(metric: CuratedMetric | undefined, id: string, locale: 'zh' | 'en'): string {
  return metric === undefined ? id : metric.name[locale];
}

/** 没在策展表里的自定义指标也要有稳定的偏向默认值。 */
export function isCurated(id: string): boolean {
  return METRIC_BY_ID.has(id);
}
