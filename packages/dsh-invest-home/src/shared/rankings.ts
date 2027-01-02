/**
 * 榜单页的**目录真源**：类目、内置榜、场景 id 与候选来源。
 *
 * 宿主半用它解析场景/可用性并投影给浏览器；浏览器半用它在控制帧到达前订阅场景并决定分组。provider 只声明自己供哪条榜。
 *
 * @module dsh-invest-home/shared/rankings
 */

import type { LocalizedText } from 'dsh-invest';

/** 一个内置类目。 */
export interface RankingCategorySeed {
  readonly id: string;
  readonly label: LocalizedText;
  readonly order: number;
}

/** 内置类目；顺序即二级 tablist 的顺序。 */
export const RANKING_CATEGORIES: readonly RankingCategorySeed[] = Object.freeze([
  { id: 'a-share', label: { zh: 'A股', en: 'A-shares' }, order: 10 },
  { id: 'sector', label: { zh: '板块', en: 'Sectors' }, order: 20 },
  { id: 'etf', label: { zh: 'ETF', en: 'ETFs' }, order: 30 },
  { id: 'convertible', label: { zh: '可转债', en: 'Convertibles' }, order: 40 },
  { id: 'futures', label: { zh: '期货', en: 'Futures' }, order: 50 },
  { id: 'hk', label: { zh: '港股', en: 'Hong Kong' }, order: 60 },
  { id: 'us', label: { zh: '美股', en: 'US' }, order: 70 },
  { id: 'index', label: { zh: '指数', en: 'Indices' }, order: 80 },
  { id: 'crypto', label: { zh: '加密', en: 'Crypto' }, order: 90 },
  { id: 'commodity', label: { zh: '黄金商品', en: 'Commodities' }, order: 100 },
  { id: 'global', label: { zh: '全球', en: 'Global' }, order: 110 },
]);

/** 榜单控制 dataset（宿主投影解析后的订阅身份）。 */
export const RANKING_DATASET_ID = 'dsh-invest-home:rankings';

/** 榜单场景版本；载荷约定变化时 +1。 */
export const RANKING_SCENE_VERSION = 1;

/** 一条榜的 dataset 引用；`scene` 是订阅身份，`id` 是默认候选。 */
export interface RankingDatasetRef {
  readonly id: string;
  readonly scene?: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly sceneParams?: Readonly<Record<string, unknown>>;
}

/** 一条内置榜的目录条目。 */
export interface HomeRankingSeed {
  readonly id: string;
  readonly category: string;
  readonly label: LocalizedText;
  readonly order: number;
  /** 载荷里的行数组路径。 */
  readonly itemsPath: string;
  /** 场景适配后、客户端排版前的行标识。 */
  readonly idPath: string;
  /** 可选的标识格式约束，作用于去除首尾空白后的值。 */
  readonly acceptId?: (id: string) => boolean;
  readonly dataset: RankingDatasetRef;
  /** 期望提供方（诊断用）。 */
  readonly provider?: string;
  /** 场景的先验候选顺序；缺席时按 provider 自荐顺序。 */
  readonly sceneOrder?: readonly string[];
}

/** 宿主解析后的实际订阅身份。 */
export interface HomeRankingResolved {
  readonly id: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly via: 'scene';
}

/** 下游注册一条榜的宿主元数据（内置榜不需要再注册）。 */
export interface HomeRankingRegistration {
  readonly id: string;
  readonly category: string;
  readonly categoryLabel?: LocalizedText;
  readonly categoryOrder?: number;
  readonly label: LocalizedText;
  readonly order?: number;
  readonly itemsPath: string;
  readonly dataset: RankingDatasetRef;
  readonly provider?: string;
}

/** 宿主投影的一条榜。 */
export interface HomeRankingView extends HomeRankingRegistration {
  readonly available: boolean;
  readonly resolved?: HomeRankingResolved;
  readonly minIntervalMs?: number;
}

/**
 * 一条榜的场景 id。
 * @param id - 榜单 id（`<plugin>:<local>`）。
 * @returns `home:ranking:<plugin>.<local>`。
 */
export function rankingSceneId(id: string): string {
  return `home:ranking:${id.replace(/:/g, '.')}`;
}

/** 场景展示名的固定前缀，组成 `主页 > 榜单 > <类目> > <榜名>`。 */
const SCENE_PATH_PAGE: LocalizedText = { zh: '主页', en: 'Home' };
const SCENE_PATH_SECTION: LocalizedText = { zh: '榜单', en: 'Rankings' };

/**
 * 一条榜的场景展示名，写成界面路径。
 *
 * 场景选择列表里只有标题是给人看的：光写「涨幅」分不出是哪一页、哪个类目下的榜。
 * @param category - 类目文案；缺席时不占路径段。
 * @param label - 榜名。
 * @returns 路径式的双语文案。
 */
export function rankingSceneTitle(category: LocalizedText | undefined, label: LocalizedText): LocalizedText {
  const segments = [
    SCENE_PATH_PAGE,
    SCENE_PATH_SECTION,
    ...(category === undefined ? [] : [category]),
    label,
  ];
  return {
    zh: segments.map((one) => one.zh).join(' > '),
    en: segments.map((one) => one.en).join(' > '),
  };
}

/** 数据源适配后的行结构由每条榜声明，类目只负责展示分组。 */
function rows(itemsPath: string, idPath: string, acceptId?: (id: string) => boolean) {
  return { itemsPath, idPath, ...(acceptId ? { acceptId } : {}) };
}

const sixDigits = (id: string) => /^\d{6}$/.test(id);

const seed = (
  id: string,
  category: string,
  zh: string,
  en: string,
  order: number,
  shape: ReturnType<typeof rows>,
  datasetId: string,
  params: Readonly<Record<string, unknown>> | undefined,
  provider: string,
  candidates?: readonly string[],
): HomeRankingSeed => ({
  id,
  category,
  label: { zh, en },
  order,
  ...shape,
  provider,
  ...(candidates === undefined ? {} : { sceneOrder: candidates }),
  dataset: {
    id: datasetId,
    scene: rankingSceneId(id),
    ...(params === undefined ? {} : { params }),
  },
});

/** 内置榜目录。 */
export const HOME_RANKING_SEED: readonly HomeRankingSeed[] = Object.freeze([
  seed('dsh-invest-home:ths-hot', 'a-share', '人气', 'Popular', 10, rows('items', 'ticker'), 'ths:hot-list', { limit: 100, period: 'day' }, 'ths'),
  seed('eastmoney:a-share-gainers', 'a-share', '涨幅', 'Gainers', 20, rows('rows', 'ticker'), 'eastmoney:hot-stocks', { limit: 100 }, 'eastmoney'),
  seed('eastmoney:a-share-losers', 'a-share', '跌幅', 'Losers', 30, rows('losers', 'ticker'), 'eastmoney:a-share-movers', { limit: 100 }, 'eastmoney', ['eastmoney:a-share-movers', 'sina:a-share-losers']),
  seed('eastmoney:a-share-main-inflow', 'a-share', '主力净流入', 'Main inflow', 40, rows('rows', 'ticker'), 'eastmoney:capital-flow', { limit: 100 }, 'eastmoney', ['eastmoney:capital-flow', 'sina:a-share-inflow']),
  seed('eastmoney:a-share-net-outflow', 'a-share', '主力净流出', 'Net outflow', 50, rows('netOutflow', 'ticker'), 'eastmoney:a-share-movers', { limit: 100 }, 'eastmoney', ['eastmoney:a-share-movers', 'sina:a-share-outflow']),
  seed('eastmoney:a-share-limit-up', 'a-share', '涨停', 'Limit up', 60, rows('rows', 'ticker'), 'eastmoney:limit-up', { limit: 100 }, 'eastmoney'),
  seed('eastmoney:a-share-lhb', 'a-share', '龙虎榜', 'Billboard', 70, rows('rows', 'ticker'), 'eastmoney:lhb', { limit: 100 }, 'eastmoney'),

  seed('eastmoney:sector-gainers', 'sector', '涨幅', 'Gainers', 10, rows('rows', 'code'), 'eastmoney:hot-sectors', { limit: 100 }, 'eastmoney', ['eastmoney:hot-sectors', 'sina:sector-boards']),
  seed('eastmoney:sector-industry', 'sector', '行业热点', 'Industry', 20, rows('industry', 'code'), 'eastmoney:hotspots', { limit: 20 }, 'eastmoney', ['eastmoney:hotspots', 'sina:sector-boards']),
  seed('eastmoney:sector-concept', 'sector', '概念热点', 'Concepts', 30, rows('concept', 'code'), 'eastmoney:hotspots', { limit: 20 }, 'eastmoney', ['eastmoney:hotspots', 'sina:concept-boards']),
  seed('eastmoney:sector-flow', 'sector', '主力资金', 'Main funds', 40, rows('rows', 'code'), 'eastmoney:board-flow', { limit: 100, boardType: 'industry', period: 'today' }, 'eastmoney'),

  seed('eastmoney:etf-amount', 'etf', '成交额', 'Turnover', 10, rows('rows', 'code', sixDigits), 'eastmoney:etf-quotes', { limit: 100, sort: 'amount' }, 'eastmoney'),
  seed('eastmoney:etf-gainers', 'etf', '涨幅', 'Gainers', 20, rows('rows', 'code', sixDigits), 'eastmoney:etf-quotes', { limit: 100, sort: 'gainers' }, 'eastmoney'),
  seed('eastmoney:etf-losers', 'etf', '跌幅', 'Losers', 30, rows('rows', 'code', sixDigits), 'eastmoney:etf-quotes', { limit: 100, sort: 'losers' }, 'eastmoney'),

  seed('sina:convertible-gainers', 'convertible', '涨幅', 'Gainers', 10, rows('rows', 'code', sixDigits), 'sina:convertibles', { limit: 100, sort: 'gainers' }, 'sina'),
  seed('sina:convertible-amount', 'convertible', '成交额', 'Turnover', 20, rows('rows', 'code', sixDigits), 'sina:convertibles', { limit: 100, sort: 'amount' }, 'sina'),
  seed('sina:convertible-losers', 'convertible', '跌幅', 'Losers', 30, rows('rows', 'code', sixDigits), 'sina:convertibles', { limit: 100, sort: 'losers' }, 'sina'),

  seed('dsh-invest-home:futures-cffex', 'futures', '中金所', 'CFFEX', 10, rows('rows', 'symbol'), 'cffex:futures-daily', { limit: 4000 }, 'cffex', ['cffex:futures-daily', 'sina:futures-movers']),
  seed('dsh-invest-home:futures-shfe', 'futures', '上期所', 'SHFE', 20, rows('rows', 'symbol'), 'shfe:futures-daily', { limit: 4000 }, 'shfe', ['shfe:futures-daily', 'sina:futures-movers']),
  seed('dsh-invest-home:futures-czce', 'futures', '郑商所', 'CZCE', 30, rows('rows', 'symbol'), 'czce:futures-daily', { limit: 4000 }, 'czce', ['czce:futures-daily', 'sina:futures-movers']),
  seed('dsh-invest-home:futures-ine', 'futures', '能源中心', 'INE', 40, rows('rows', 'symbol'), 'ine:futures-daily', { limit: 4000 }, 'ine', ['ine:futures-daily', 'sina:futures-movers']),

  seed('eastmoney:hk-gainers', 'hk', '涨幅', 'Gainers', 10, rows('gainers', 'code'), 'eastmoney:hk-movers', { limit: 50 }, 'eastmoney', ['eastmoney:hk-movers', 'sina:hk-gainers']),
  seed('eastmoney:hk-losers', 'hk', '跌幅', 'Losers', 20, rows('losers', 'code'), 'eastmoney:hk-movers', { limit: 50 }, 'eastmoney', ['eastmoney:hk-movers', 'sina:hk-losers']),
  seed('eastmoney:us-gainers', 'us', '涨幅', 'Gainers', 10, rows('gainers', 'code'), 'eastmoney:us-movers', { limit: 50 }, 'eastmoney'),
  seed('eastmoney:us-losers', 'us', '跌幅', 'Losers', 20, rows('losers', 'code'), 'eastmoney:us-movers', { limit: 50 }, 'eastmoney'),

  seed('eastmoney:index-quotes', 'index', '指数', 'Indices', 10, rows('quotes', 'id'), 'eastmoney:index-quotes', undefined, 'eastmoney'),

  seed('dsh-invest-home:crypto-market-cap', 'crypto', '市值', 'Market cap', 10, rows('rows', 'id'), 'coingecko:top-coins', { limit: 50, sort: 'market_cap' }, 'coingecko'),
  seed('dsh-invest-home:crypto-gainers', 'crypto', '涨幅', 'Gainers', 20, rows('rows', 'id'), 'coingecko:top-coins', { limit: 50, sort: 'gainers' }, 'coingecko', ['coingecko:top-coins', 'binance:top-tickers']),
  seed('dsh-invest-home:crypto-volume', 'crypto', '成交额', 'Turnover', 30, rows('rows', 'id'), 'coingecko:top-coins', { limit: 50, sort: 'volume' }, 'coingecko'),

  seed('sina:metals', 'commodity', '黄金白银', 'Metals', 10, rows('quotes', 'id'), 'sina:metals', undefined, 'sina'),

  seed('sina:world-indices', 'global', '全球指数', 'World indices', 10, rows('quotes', 'id'), 'sina:world-indices', undefined, 'sina'),
]);

const SEED_BY_ID = new Map(HOME_RANKING_SEED.map(entry => [entry.id, entry]));

/** 内置榜的标识契约，供宿主和客户端共同使用。 */
export function rankingSeedOf(id: string): HomeRankingSeed | undefined {
  return SEED_BY_ID.get(id);
}

/** 按榜单声明检查行标识。 */
export function validRankingId(value: unknown, entry: HomeRankingSeed): value is string {
  if (typeof value !== 'string') return false;
  const id = value.trim();
  return id !== '' && (entry.acceptId?.(id) ?? true);
}

const SCENE_BY_RANKING = new Map<string, HomeRankingResolved>();
for (const { id, dataset } of HOME_RANKING_SEED) {
  const params = dataset.sceneParams ?? dataset.params;
  if (dataset.scene) SCENE_BY_RANKING.set(id, {
    id: dataset.scene, via: 'scene', ...(params === undefined ? {} : { params }),
  });
}

/** 目录首帧前，内置榜的场景和参数也取自同一份种子。 */
export function rankingSceneOf(id: string): HomeRankingResolved | undefined {
  return SCENE_BY_RANKING.get(id);
}
