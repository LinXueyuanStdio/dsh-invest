import type { SceneDeclaration } from 'dsh-invest';
import { validateOverseasPayload } from './board-scenes.ts';
import { isNumber, isRecord, isText } from './scene-validate.ts';
import { scenePath } from './scene-title.ts';

// 这两组在普通板切到只覆盖部分标的的源时仍需独立供数。
export const REGIONAL_INDICES = ['taiex', 'nifty', 'mib', 'smi', 'rut', 'tsx', 'tasi'];
export const GLOBAL = {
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

export const GLOBAL_SCENES = [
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
