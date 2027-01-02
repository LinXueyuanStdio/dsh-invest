import type { SceneDeclaration } from 'dsh-invest';
import { validateOverseasPayload } from './board-scenes.ts';
import { isNumber, isRecord, isText } from './scene-validate.ts';
import { scenePath } from './scene-title.ts';

// 这两组在普通板切到只覆盖部分标的的源时仍需独立供数。
export const REGIONAL_INDICES = ['taiex', 'nifty', 'mib', 'smi', 'rut', 'tsx', 'tasi'];
export const GLOBAL = {
  sectors: 'market:world-sectors', macro: 'market:world-macro', stocks: 'market:metal-stock',
  earnings: 'market:company-earnings',
  funds: 'market:cross-border', official: 'market:csi-valuation',
  returns: 'market:world-returns', policy: 'market:policy-rates', overnight: 'market:us-overnight',
  shibor: 'market:shibor', positions: 'market:gold-positions', metals: 'market:metal-positions',
  asia: 'market:asia-futures', regional: 'market:regional-indices', russell: 'market:russell-future',
  indices: 'market:world-extra', fx: 'market:world-fx', contracts: 'market:world-contracts',
  curve: 'market:us-curve', euro: 'market:euro-yield', fixing: 'market:cny-fixing',
  hours: 'market:world-hours', events: 'calendar:macro',
} as const;

export const ZONES = ['Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Europe/London', 'America/New_York'] as const;
export interface Hours {
  timezone: string;
  sessions: readonly { open: string; close: string }[];
  holidays?: readonly string[];
}
export interface Point { date: string; value: number }
export type Curve = Record<string, readonly Point[]>;
export interface Fixing { date: string; rows: { pair: string; price: number }[] }
export interface MacroEvent {
  date: string; time?: string; event: string; country?: string; importance?: number;
  forecast?: string; previous?: string; actual?: string;
}

function points(data: unknown) {
  return Array.isArray(data) && data.every(row => isRecord(row) && isText(row.date) && isNumber(row.value));
}

function scene(id: string, zh: string, en: string, validate: SceneDeclaration['validate']): SceneDeclaration {
  const order = id === GLOBAL.indices ? ['yahoo:world-extra', 'sina:world-extra']
    : id === GLOBAL.contracts ? ['yahoo:world-contracts', 'sina:futures']
      : id === GLOBAL.fx ? ['sina:world-fx', 'yahoo:world-fx'] : undefined;
  return { id, version: 1, title: scenePath('global', { zh, en }), validate,
    ...(order ? { order, budgetMs: 12000 } : {}) };
}

export const CROSS_BORDER: Record<string, string> = {
  '513100': 'ndx', '513500': 'sp500', '513520': 'nikkei', '513030': 'dax', '513080': 'cac',
};
export interface CrossBoard {
  rows: CrossFund[];
  basket?: { date: string; since: string; weights: { code: string; pct: number; delta: number }[] };
}
export interface CrossFund { code: string; date: string; nav: number; since?: string; flow?: number }
export type Period = 'day' | 'week' | 'month' | 'ytd';
export type Performance = { hourly?: boolean; id: string; date: string; price: number } & Partial<Record<Period, number>>;
export interface Policy { area: string; date: string; changed?: string; rate: number; previous?: number }
export interface Shibor { date: string; rows: { term: string; ratePct: number; changeBp?: number }[] }
export interface Positions { date: string; long: number; short: number; changeLong?: number; changeShort?: number }

export const ASSET_IDS = ['sp500', 'treasury', 'gold', 'oil', 'dollar', 'btc'] as const;
export const METAL_RATIOS = ['goldSilver', 'goldOil', 'copperGold'] as const;
export interface Correlation { date: string; start: string; days: number; matrix: (number | null)[][] }
export interface Ratio { id: string; date: string; values: number[] }
export interface WorldPerformance { rows: Performance[]; correlations?: Correlation[]; ratios?: Ratio[] }
export interface MacroRow { id: string; date: string; value: number; change: number | null; previous?: { value: number; date: string } | null }
export interface MetalStocks {
  date: string;
  rows: { product: string; current: number; previous: number; change: number; unit: string; warrants: boolean }[];
}
export interface EarningsRow { symbol: string; date: string; hour: string; eps?: number; revenue?: number }

function validPositions(data: unknown) {
  return dated(data) && isNumber(data.long) && isNumber(data.short) && optional(data.changeLong)
    && optional(data.changeShort) || 'Invalid non-commercial positions';
}

function validAnalysis(data: Record<string, unknown>) {
  const size = ASSET_IDS.length;
  return (data.correlations === undefined || Array.isArray(data.correlations) && data.correlations.every(c =>
    dated(c) && isText(c.start) && isNumber(c.days) && Array.isArray(c.matrix) && c.matrix.length === size
      && c.matrix.every(row => Array.isArray(row) && row.length === size
        && row.every(n => n === null || isNumber(n) && Math.abs(n) <= 1))))
    && (data.ratios === undefined || Array.isArray(data.ratios) && data.ratios.every(r =>
      dated(r) && isText(r.id) && Array.isArray(r.values) && r.values.length >= 2 && r.values.every(isNumber)));
}

function optional(value: unknown) { return value === undefined || isNumber(value); }
function dated(data: unknown): data is Record<string, unknown> {
  return isRecord(data) && isText(data.date);
}

export const GLOBAL_SCENES = [
  scene(GLOBAL.sectors, '全球行业 ETF', 'Global sector ETFs', validateOverseasPayload),
  scene(GLOBAL.macro, '主要经济体指标', 'Major economies', data =>
    Array.isArray(data) && data.length > 0 && data.every(r => dated(r) && isText(r.id) && isNumber(r.value)
      && (r.change === null || isNumber(r.change))
      && (r.previous == null || dated(r.previous) && isNumber(r.previous.value))) || 'Invalid World Bank series'),
  scene(GLOBAL.stocks, '金属库存周报', 'Weekly metal stocks', data =>
    dated(data) && Array.isArray(data.rows) && data.rows.length > 0 && data.rows.every(r => isRecord(r)
      && isText(r.product) && isNumber(r.current) && isNumber(r.previous) && isNumber(r.change)
      && (r.unit === 'kg' || r.unit === 't') && typeof r.warrants === 'boolean') || 'Invalid inventory'),
  scene(GLOBAL.earnings, '重点公司财报日历', 'Corporate earnings', data =>
    Array.isArray(data) && data.every(r => dated(r) && isText(r.symbol) && typeof r.hour === 'string'
      && optional(r.eps) && optional(r.revenue)) || 'Invalid earnings calendar'),
  scene(GLOBAL.official, '中证指数估值', 'CSI index valuations', data =>
    isRecord(data) && isText(data.index) && isText(data.asOf) && optional(data.peTotal) && optional(data.peCalculation)
      && optional(data.pb) && optional(data.peTtm) && optional(data.peTtmPercentile10y)
      && (isNumber(data.peTtm) || isNumber(data.peTotal) || isNumber(data.peCalculation)) || 'Invalid CSI valuation'),
  scene(GLOBAL.funds, '跨境 ETF 净值与申赎', 'Cross-border NAV and flows', data =>
    isRecord(data) && Array.isArray(data.rows) && data.rows.length > 0 && data.rows.every(row =>
      dated(row) && isText(row.code) && isNumber(row.nav) && row.nav > 0
      && (row.flow === undefined || isNumber(row.flow) && isText(row.since)))
      && (data.basket === undefined || dated(data.basket) && isText(data.basket.since)
        && Array.isArray(data.basket.weights) && data.basket.weights.length === Object.keys(CROSS_BORDER).length
        && data.basket.weights.every(row => isRecord(row) && isText(row.code) && isNumber(row.pct) && isNumber(row.delta)))
      || 'Invalid NAV'),
  scene(GLOBAL.returns, '跨市场价格表现', 'World price returns', data =>
    isRecord(data) && validAnalysis(data) && Array.isArray(data.rows) && data.rows.length > 0 && data.rows.every(row =>
      dated(row) && isText(row.id) && isNumber(row.price) && isNumber(row.day)
      && (row.hourly === undefined || typeof row.hourly === 'boolean') && [row.week, row.month, row.ytd].every(optional)) || 'Invalid returns'),
  scene(GLOBAL.policy, '全球央行利率', 'Policy rates', data =>
    isRecord(data) && Array.isArray(data.rows) && data.rows.length > 0 && data.rows.every(row =>
      dated(row) && isText(row.area) && isNumber(row.rate) && optional(row.previous)
      && (row.changed === undefined || isText(row.changed))) || 'Invalid policy rates'),
  scene(GLOBAL.overnight, '美元隔夜利率', 'USD overnight rates', data => points(data) || 'Invalid overnight rates'),
  scene(GLOBAL.shibor, '上海银行间同业拆放利率', 'Shibor', data =>
    dated(data) && Array.isArray(data.rows) && data.rows.every(row =>
      isRecord(row) && isText(row.term) && isNumber(row.ratePct) && optional(row.changeBp)) || 'Invalid Shibor'),
  scene(GLOBAL.positions, '黄金非商业持仓', 'Gold non-commercial positions', validPositions),
  scene(GLOBAL.metals, '白银和铜非商业持仓', 'Silver and copper non-commercial positions', validPositions),
  scene(GLOBAL.asia, '亚太期货补充', 'Asia-Pacific futures', validateOverseasPayload),
  scene(GLOBAL.regional, '区域股指补充', 'Regional indices', validateOverseasPayload),
  scene(GLOBAL.russell, '罗素 2000 期货', 'Russell 2000 futures', validateOverseasPayload),
  scene(GLOBAL.indices, '更多全球指数', 'More world indices', validateOverseasPayload),
  scene(GLOBAL.fx, '主要汇率', 'Major FX pairs', validateOverseasPayload),
  scene(GLOBAL.contracts, '海外股指与商品期货', 'Global futures', validateOverseasPayload),
  scene(GLOBAL.curve, '美债收益率曲线', 'US Treasury curve', data =>
    isRecord(data) && points(data['10y']) && Object.values(data).every(points) || 'Invalid Treasury curve'),
  scene(GLOBAL.euro, '欧元区 AAA 国债', 'Euro area AAA yield', data => points(data) || 'Invalid yields'),
  scene(GLOBAL.fixing, '人民币中间价', 'CNY fixing', data =>
    isRecord(data) && isText(data.date) && Array.isArray(data.rows)
      && data.rows.every(row => isRecord(row) && isText(row.pair) && isNumber(row.price)) || 'Invalid fixing'),
  scene(GLOBAL.hours, '全球市场时钟', 'World market hours', data =>
    Array.isArray(data) && data.every(row => isRecord(row) && isText(row.timezone)
      && Array.isArray(row.sessions) && row.sessions.every(s => isRecord(s) && isText(s.open) && isText(s.close))
      && (row.holidays === undefined || Array.isArray(row.holidays) && row.holidays.every(isText))) || 'Invalid hours'),
];
