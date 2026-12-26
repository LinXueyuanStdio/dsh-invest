import type { SceneDeclaration } from 'dsh-invest';
import { isNumber, isRecord, isText } from './scene-validate.ts';
import { scenePath, type SceneCategoryId } from './scene-title.ts';

export interface Manager {
  name: string;
  since?: string;
  days?: number;
  returnPct?: number;
}

export interface ResearchRow {
  name: string;
  code?: string;
  note?: string;
  date?: string;
  time?: string;
  url?: string;
  target?: { ticker: string; venue: string };
  changePct?: number;
  price?: number;
  amount?: number;
  count?: number;
  subscriptionCode?: string;
  subscription?: string;
  listing?: string;
  company?: string;
  manager?: string;
  managers?: Manager[];
  inception?: string;
  nav?: number;
  weight?: number;
  basis?: number;
  exchange?: string;
  lastTrade?: string;
  end?: string;
  multiplier?: number;
  unit?: string;
}

export interface ResearchPage {
  rows: ResearchRow[];
  date?: string;
  total?: number;
  sealed?: number;
  touched?: number;
  opened?: number;
  sealPct?: number;
}

function validate(data: unknown): true | string {
  if (!isRecord(data) || !Array.isArray(data.rows)) return 'Expected rows';
  if (data.date !== undefined && !isText(data.date)) return 'Invalid date';
  for (const key of ['total', 'sealed', 'touched', 'opened', 'sealPct']) {
    if (data[key] !== undefined && !isNumber(data[key])) return 'Invalid ' + key;
  }
  for (const row of data.rows) {
    if (!isRecord(row) || !isText(row.name)) return 'Expected a named row';
    for (const key of ['changePct', 'price', 'amount', 'count', 'nav', 'weight', 'basis', 'multiplier']) {
      if (row[key] !== undefined && !isNumber(row[key])) return 'Invalid ' + key;
    }
    for (const key of ['code', 'note', 'date', 'time', 'subscriptionCode', 'subscription', 'listing',
      'company', 'manager', 'inception', 'exchange', 'lastTrade', 'end', 'unit']) {
      if (row[key] !== undefined && typeof row[key] !== 'string') return 'Invalid ' + key;
    }
    if (row.url !== undefined && (!isText(row.url) || !/^https?:\/\//iu.test(row.url))) return 'Invalid URL';
    if (row.target !== undefined && (!isRecord(row.target) || !isText(row.target.ticker) || !isText(row.target.venue))) return 'Invalid target';
    if (row.managers !== undefined && (!Array.isArray(row.managers) || !row.managers.every(m => isRecord(m) && isText(m.name)
      && (m.since === undefined || isText(m.since)) && (m.days === undefined || isNumber(m.days))
      && (m.returnPct === undefined || isNumber(m.returnPct))))) return 'Invalid manager';
  }
  return true;
}

function entry(id: string, category: SceneCategoryId, zh: string, en: string): SceneDeclaration {
  return { id, version: 1, title: scenePath(category, { zh, en }), validate };
}

export const RESEARCH_SCENES = [
  entry('market:auction-benchmark', 'a-share', '竞价风向标', 'Opening auction'),
  entry('market:limit-statistics', 'a-share', '涨停强度', 'Limit-up strength'),
  entry('market:opened-limits', 'a-share', '炸板池', 'Reopened limits'),
  entry('market:limit-down', 'a-share', '跌停池', 'Limit-down pool'),
  entry('market:sector-directory', 'a-share', '板块目录', 'Sector directory'),
  entry('market:ipo-calendar', 'a-share', '新股日历', 'IPO calendar'),
  entry('market:fund-profile', 'etf', '场外公募', 'Mutual funds'),
  entry('market:fund-portfolio', 'etf', '披露持仓', 'Disclosed holdings'),
  entry('market:futures-basis', 'futures', '主连基差', 'Continuous futures basis'),
  entry('market:futures-main', 'futures', '主力合约', 'Active contracts'),
  entry('market:option-varieties', 'options', '期权品种', 'Option classes'),
  entry('market:option-contracts', 'options', '期权合约', 'Option contracts'),
  entry('market:topics', 'news', '热门专题', 'Trending stories'),
  entry('instrument:auction', 'a-share', '个股集合竞价', 'Stock opening auction'),
  entry('instrument:stock-events', 'a-share', '近期异动解读', 'Recent stock events'),
];
