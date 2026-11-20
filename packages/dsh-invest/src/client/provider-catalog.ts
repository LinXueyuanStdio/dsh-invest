/**
 * 插件页/管理面的产品分类表：包名 → 分组、顺序、chips、覆盖说明、文档链接。
 *
 * 这张表**不是** provider 的注册契约：没登记的第三方源会落到「其它数据源」，
 * 不会被拒绝。它只决定产品怎么分组、先说哪一组、每行标什么能力。
 *
 * @module dsh-invest/client/provider-catalog
 */

import type { LocalizedText } from '../shared/locale.ts';

/** 分组 id。顺序即页面顺序。 */
export type ProviderGroupId = 'a-share' | 'global-equity' | 'crypto' | 'prediction' | 'news' | 'discovery' | 'workbench';

/** 一行能标的能力；文案在字典里（`chip.*`）。 */
export type ProviderChip =
  | 'quote' | 'catalog' | 'detail' | 'news' | 'filing'
  | 'rank' | 'profile' | 'trading' | 'community' | 'snapshot';

/** 一个 provider（或工作台组件）的展示分类。 */
export interface ProviderCatalogEntry {
  readonly package: string;
  /** 行里显示的名字（产品文案；provider 自己的 locale 是另一份）。 */
  readonly title: LocalizedText;
  readonly group: ProviderGroupId;
  /** 组内顺序；小的在前。 */
  readonly order: number;
  readonly chips: readonly ProviderChip[];
  /** 行里的一句说明；与 locale 描述同义，但由产品统一。 */
  readonly summary: LocalizedText;
  /** 展开里的一行覆盖说明。 */
  readonly coverage: LocalizedText;
  /** 文档地址（GitHub 包目录）。 */
  readonly docs: string;
  /** 是否注册了 provider 配置后端（决定行页里有没有字段）。 */
  readonly configurable?: boolean;
}

/** 分组元数据；标题/说明的文案在字典里。 */
export interface ProviderGroup {
  readonly id: ProviderGroupId;
  readonly order: number;
  readonly titleKey: string;
  readonly descriptionKey: string;
}

const REPO = 'https://github.com/LinXueyuanStdio/dsh-invest/tree/main';

/** 七个分组。 */
export const PROVIDER_GROUPS: readonly ProviderGroup[] = [
  { id: 'a-share', order: 10, titleKey: 'pluginGroup.aShare', descriptionKey: 'pluginGroup.aShareDesc' },
  { id: 'global-equity', order: 20, titleKey: 'pluginGroup.globalEquity', descriptionKey: 'pluginGroup.globalEquityDesc' },
  { id: 'crypto', order: 30, titleKey: 'pluginGroup.crypto', descriptionKey: 'pluginGroup.cryptoDesc' },
  { id: 'prediction', order: 40, titleKey: 'pluginGroup.prediction', descriptionKey: 'pluginGroup.predictionDesc' },
  { id: 'news', order: 50, titleKey: 'pluginGroup.news', descriptionKey: 'pluginGroup.newsDesc' },
  { id: 'discovery', order: 60, titleKey: 'pluginGroup.discovery', descriptionKey: 'pluginGroup.discoveryDesc' },
  { id: 'workbench', order: 70, titleKey: 'pluginGroup.workbench', descriptionKey: 'pluginGroup.workbenchDesc' },
];

/** 16 个数据源。 */
export const PROVIDER_CATALOG: readonly ProviderCatalogEntry[] = [
  {
    package: 'dsh-invest-provider-tencent-finance',
    title: { zh: '腾讯 A 股 / 指数', en: 'Tencent A-shares / Indices' },
    group: 'a-share',
    order: 10,
    chips: ['quote', 'catalog', 'detail'],
    summary: { zh: '沪深京 A 股与指数；K 线、目录、盘口，免 Key。', en: 'Shanghai/Shenzhen/Beijing A-shares and indices; bars, directory and depth, no key.' },
    coverage: { zh: '沪深京 A 股与主要指数；日线 / 周线 / 月线与分钟线', en: 'Shanghai/Shenzhen/Beijing A-shares and major indices; daily/weekly/monthly and intraday' },
    docs: `${REPO}/integrations/dsh-invest-provider-tencent-finance`,
  },
  {
    package: 'dsh-invest-provider-eastmoney',
    title: { zh: '东方财富 ETF', en: 'Eastmoney ETFs' },
    group: 'a-share',
    order: 20,
    chips: ['quote', 'catalog', 'rank'],
    summary: { zh: '沪深场内 ETF 目录与前复权 K 线；附 A 股新闻与 F10。', en: 'Shanghai/Shenzhen listed ETF directory and adjusted bars; plus A-share news and profiles.' },
    coverage: { zh: '沪深场内 ETF；前复权日线、A 股新闻与 F10', en: 'Shanghai/Shenzhen listed ETFs; adjusted daily bars, A-share news and company profiles' },
    docs: `${REPO}/integrations/dsh-invest-provider-eastmoney`,
  },
  {
    package: 'dsh-invest-provider-sse',
    title: { zh: '上交所 ETF', en: 'SSE ETFs' },
    group: 'a-share',
    order: 30,
    chips: ['quote', 'catalog'],
    summary: { zh: '上交所 ETF 目录与日线；周/月由日线聚合。', en: 'SSE ETF directory and daily bars; weekly/monthly aggregated from daily.' },
    coverage: { zh: '上交所 ETF；日线（周 / 月由日线聚合）', en: 'SSE ETFs; daily bars (weekly/monthly aggregated)' },
    docs: `${REPO}/integrations/dsh-invest-provider-sse`,
  },
  {
    package: 'dsh-invest-provider-szse',
    title: { zh: '深交所 ETF', en: 'SZSE ETFs' },
    group: 'a-share',
    order: 40,
    chips: ['quote', 'catalog'],
    summary: { zh: '深交所 ETF 目录与日线；周/月由日线聚合。', en: 'SZSE ETF directory and daily bars; weekly/monthly aggregated from daily.' },
    coverage: { zh: '深交所 ETF；日线（周 / 月由日线聚合）', en: 'SZSE ETFs; daily bars (weekly/monthly aggregated)' },
    docs: `${REPO}/integrations/dsh-invest-provider-szse`,
  },
  {
    package: 'dsh-invest-provider-ths',
    title: { zh: '同花顺热榜', en: 'THS rankings' },
    group: 'a-share',
    order: 50,
    chips: ['rank'],
    summary: { zh: 'A 股人气热榜与题材归因；只读榜单。', en: 'A-share popularity rankings and theme attribution; read-only.' },
    coverage: { zh: 'A 股人气榜、题材归因与涨停揭秘', en: 'A-share popularity ranking, theme attribution and limit-up breakdown' },
    docs: `${REPO}/integrations/dsh-invest-provider-ths`,
  },
  {
    package: 'dsh-invest-provider-fmp',
    title: { zh: 'FMP 美股', en: 'FMP US equities' },
    group: 'global-equity',
    order: 10,
    chips: ['quote', 'catalog', 'news'],
    summary: { zh: '美股日线与标的目录；需要 FMP API Key。', en: 'US daily bars and symbol directory; FMP API key required.' },
    coverage: { zh: '美股 EOD、股票 / ETF 目录；简况与新闻', en: 'US EOD bars, stock/ETF directories, profiles and news' },
    docs: `${REPO}/integrations/dsh-invest-provider-fmp`,
    configurable: true,
  },
  {
    package: 'dsh-invest-provider-longbridge',
    title: { zh: '长桥 港股/美股', en: 'Longbridge HK/US' },
    group: 'global-equity',
    order: 20,
    chips: ['quote', 'trading'],
    summary: { zh: '港股/美股行情、账户与交易；需要长桥凭据。', en: 'HK/US quotes, accounts and trading; Longbridge credentials required.' },
    coverage: { zh: '港股 / 美股行情；账户与交易执行', en: 'HK/US quotes; accounts and trade execution' },
    docs: `${REPO}/integrations/dsh-invest-provider-longbridge`,
    configurable: true,
  },
  {
    package: 'dsh-invest-provider-binance',
    title: { zh: 'Binance 行情与交易', en: 'Binance market & trading' },
    group: 'crypto',
    order: 10,
    chips: ['quote', 'trading'],
    summary: { zh: '加密现货/永续 K 线；可接实盘或测试网账户下单。', en: 'Crypto spot/perpetual bars; connect a live or testnet account to trade.' },
    coverage: { zh: '现货、USDⓈ-M 永续、COIN-M；K 线、详情与交易', en: 'Spot, USDⓈ-M perpetuals, COIN-M; bars, detail and trading' },
    docs: `${REPO}/integrations/dsh-invest-provider-binance`,
    configurable: true,
  },
  {
    package: 'dsh-invest-provider-ccxt',
    title: { zh: 'CCXT 多交易所', en: 'CCXT exchanges' },
    group: 'crypto',
    order: 20,
    chips: ['quote', 'trading'],
    summary: { zh: 'CCXT 接入的加密交易所；精选 6 家，长尾自动发现。', en: 'Crypto exchanges through CCXT; six curated venues plus long-tail discovery.' },
    coverage: { zh: '精选 6 家 + 运行时发现的长尾交易所', en: 'Six curated exchanges plus long-tail venues discovered at runtime' },
    docs: `${REPO}/integrations/dsh-invest-provider-ccxt`,
    configurable: true,
  },
  {
    package: 'dsh-invest-provider-coingecko',
    title: { zh: 'CoinGecko 币种资料', en: 'CoinGecko profiles' },
    group: 'crypto',
    order: 30,
    chips: ['profile'],
    summary: { zh: '币种简介、市场数据与相关链接；免 Key。', en: 'Coin profiles, market data and links; no key needed.' },
    coverage: { zh: '币种概况、市场数据与相关链接', en: 'Coin overview, market data and links' },
    docs: `${REPO}/integrations/dsh-invest-provider-coingecko`,
    configurable: true,
  },
  {
    package: 'dsh-invest-provider-polymarket',
    title: { zh: 'Polymarket 预测市场', en: 'Polymarket' },
    group: 'prediction',
    order: 10,
    chips: ['quote', 'catalog'],
    summary: { zh: '事件合约概率的目录、K 线与简况；只读。', en: 'Event-contract probability directory, bars and profiles; read-only.' },
    coverage: { zh: '事件合约；概率 K 线、目录与简况（只读）', en: 'Event contracts; probability bars, directory and profiles (read-only)' },
    docs: `${REPO}/integrations/dsh-invest-provider-polymarket`,
  },
  {
    package: 'dsh-invest-provider-cninfo',
    title: { zh: '巨潮资讯公告', en: 'CNINFO filings' },
    group: 'news',
    order: 10,
    chips: ['filing'],
    summary: { zh: '沪深京上市公司公告；按标的检索。', en: 'Listed-company filings for Shanghai/Shenzhen/Beijing; searchable by symbol.' },
    coverage: { zh: '沪深京上市公司公告；按标的检索', en: 'Listed-company filings for Shanghai/Shenzhen/Beijing; searchable by symbol' },
    docs: `${REPO}/integrations/dsh-invest-provider-cninfo`,
  },
  {
    package: 'dsh-invest-provider-coindesk',
    title: { zh: 'CoinDesk 加密资讯', en: 'CoinDesk news' },
    group: 'news',
    order: 20,
    chips: ['news'],
    summary: { zh: '加密新闻 RSS；免 Key。', en: 'Crypto news RSS; no key needed.' },
    coverage: { zh: '加密新闻 RSS；免 Key', en: 'Crypto news RSS; no key needed' },
    docs: `${REPO}/integrations/dsh-invest-provider-coindesk`,
  },
  {
    package: 'dsh-invest-provider-theblock',
    title: { zh: 'The Block 加密资讯', en: 'The Block news' },
    group: 'news',
    order: 30,
    chips: ['news'],
    summary: { zh: '加密新闻 RSS；免 Key。', en: 'Crypto news RSS; no key needed.' },
    coverage: { zh: '加密新闻 RSS；免 Key', en: 'Crypto news RSS; no key needed' },
    docs: `${REPO}/integrations/dsh-invest-provider-theblock`,
  },
  {
    package: 'dsh-invest-provider-sina',
    title: { zh: '新浪全球行情', en: 'Sina global snapshots' },
    group: 'discovery',
    order: 10,
    chips: ['snapshot'],
    summary: { zh: '上证、恒生、纳指、韩综、日经、布伦特、纽约金的实时快照。', en: 'Live snapshots of SSE, Hang Seng, Nasdaq, KOSPI, Nikkei, Brent and NY gold.' },
    coverage: { zh: '上证、恒生、纳指、韩综、日经、布伦特、纽约金的实时快照', en: 'Live snapshots of SSE, Hang Seng, Nasdaq, KOSPI, Nikkei, Brent and NY gold' },
    docs: `${REPO}/integrations/dsh-invest-provider-sina`,
  },
  {
    package: 'dsh-invest-provider-viben',
    title: { zh: 'Viben 社区', en: 'Viben community' },
    group: 'discovery',
    order: 20,
    chips: ['community'],
    summary: { zh: '社区关注/推荐/热榜与「今天炒什么」；匿名可读。', en: 'Community following/recommendations/hot list and the daily pick; readable anonymously.' },
    coverage: { zh: '关注 / 推荐 / 热榜与「今天炒什么」；匿名可读', en: 'Following / recommendations / hot list and the daily community pick; readable anonymously' },
    docs: `${REPO}/integrations/dsh-invest-provider-viben`,
  },
];

/** 六个工作台组件（不是数据源）。 */
export const WORKBENCH_COMPONENTS: readonly ProviderCatalogEntry[] = [
  { package: 'dsh-invest', title: { zh: '投资内核', en: 'Invest core' }, group: 'workbench', order: 10, chips: [], summary: { zh: '投资页、图表库、窗口与数据源服务面。', en: 'Invest page, chart library, windows and the data-source surface.' }, coverage: { zh: '投资页、图表库、窗口与数据源服务面', en: 'Invest page, chart library, windows and the data-source service surface' }, docs: `${REPO}/packages/dsh-invest` },
  { package: 'dsh-invest-home', title: { zh: '首页', en: 'Home' }, group: 'workbench', order: 20, chips: [], summary: { zh: '首页：头像 / 搜索 / 消息与可注入 tablist。', en: 'Home: account/search/messages and an injectable tab list.' }, coverage: { zh: '首页：头像 / 搜索 / 消息与可注入 tablist', en: 'Home: account/search/messages and an injectable tab list' }, docs: `${REPO}/packages/dsh-invest-home` },
  { package: 'dsh-invest-market', title: { zh: '行情', en: 'Market' }, group: 'workbench', order: 30, chips: [], summary: { zh: '行情页：全球 / 指数 / 分时 / 排行 / 热点 / 资讯。', en: 'Market page: global / indices / intraday / rankings / themes / news.' }, coverage: { zh: '行情页：全球 / 指数 / 分时 / 排行 / 热点 / 资讯', en: 'Market page: global / indices / intraday / rankings / themes / news' }, docs: `${REPO}/packages/dsh-invest-market` },
  { package: 'dsh-invest-watchlist', title: { zh: '自选', en: 'Watchlist' }, group: 'workbench', order: 40, chips: [], summary: { zh: '自选主表、分组与表格设置。', en: 'Watchlist table, groups and table settings.' }, coverage: { zh: '自选主表、分组与表格设置', en: 'Watchlist table, groups and table settings' }, docs: `${REPO}/packages/dsh-invest-watchlist` },
  { package: 'dsh-invest-asset', title: { zh: '资产', en: 'Portfolio' }, group: 'workbench', order: 50, chips: [], summary: { zh: '账户 / 策略组合的持仓、敞口与盈亏。', en: 'Holdings, exposure and P&L for accounts and strategy portfolios.' }, coverage: { zh: '账户 / 策略组合的持仓、敞口与盈亏', en: 'Holdings, exposure and P&L for accounts and strategy portfolios' }, docs: `${REPO}/packages/dsh-invest-asset` },
  { package: 'dsh-invest-pine', title: { zh: 'Pine 指标引擎', en: 'Pine engines' }, group: 'workbench', order: 60, chips: [], summary: { zh: 'Pine Script 指标引擎（AGPL-3.0-only）。', en: 'Pine Script indicator engines (AGPL-3.0-only).' }, coverage: { zh: 'Pine Script 指标引擎（AGPL-3.0-only）', en: 'Pine Script indicator engines (AGPL-3.0-only)' }, docs: `${REPO}/packages/dsh-invest-pine` },
];

/** 全部 provider 包名（行页要覆盖它们）。 */
export const ALL_PROVIDER_PACKAGES: readonly string[] = PROVIDER_CATALOG.map((entry) => entry.package);

/** 注册了配置后端、行页里有字段的 provider。 */
export const CONFIGURABLE_PROVIDERS: readonly string[] = PROVIDER_CATALOG
  .filter((entry) => entry.configurable === true)
  .map((entry) => entry.package);

/** 按包名取一条分类；没登记返回 undefined（落到「其它」）。 */
export function catalogEntryOf(packageName: string): ProviderCatalogEntry | undefined {
  return PROVIDER_CATALOG.find((entry) => entry.package === packageName)
    ?? WORKBENCH_COMPONENTS.find((entry) => entry.package === packageName);
}

/** 一个组里的 provider 条目（按 order）。 */
export function catalogOfGroup(group: ProviderGroupId): readonly ProviderCatalogEntry[] {
  return [...PROVIDER_CATALOG, ...WORKBENCH_COMPONENTS]
    .filter((entry) => entry.group === group)
    .sort((left, right) => left.order - right.order);
}
