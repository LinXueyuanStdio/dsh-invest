/**
 * CoinGecko provider 的身份与出厂参数。
 *
 * 这些字符串同时出现在注册表 id、请求 URL、诊断前缀与产物自检里;只留一份字面量。
 *
 * @module dsh-invest-provider-coingecko/shared/descriptor
 */

/** 注册表 / 面板「来源」处的 provider id。必须是 `<plugin>:<local>`。 */
export const DETAIL_ID = 'coingecko:profile';

/** 详情 provider 的展示名(双语)。 */
export const DETAIL_LABEL = { zh: 'CoinGecko', en: 'CoinGecko' } as const;

/**
 * 同一 section 多 provider 时的排序(小的先)。
 *
 * 40 是契约固定值。加密币种资料与公司 F10 不会同时命中同一标的,所以这个数字
 * 不承担「谁覆盖谁」的语义;它只保证同一 section 的候选顺序稳定。
 */
export const DETAIL_PRIORITY = 40;

/** 插件的 loader 名(诊断/日志前缀都用它)。 */
export const PLUGIN_NAME = 'dsh-invest-provider-coingecko';

/** 诊断前缀。 */
export const LOG_PREFIX = `[${PLUGIN_NAME}]`;

/** CoinGecko 公共 API 的 origin。 */
export const API_BASE = 'https://api.coingecko.com';

/** 币种搜索路径。 */
export const SEARCH_PATH = '/api/v3/search';

/** 币种资料路径(后面拼 `<id>`)。 */
export const COINS_PATH = '/api/v3/coins';

/**
 * 币种资料的查询串。
 *
 * 全部显式关掉不需要的面:localization / tickers / community / developer /
 * sparkline 都会让响应变大、变慢,而面板只用 overview / description / market /
 * links。`market_data=true` 是市场行情段的唯一来源。
 */
export const COIN_QUERY = 'localization=false&tickers=false&market_data=true'
  + '&community_data=false&developer_data=false&sparkline=false';

/** 配置里 `apiKeyEnv` 的默认值 —— 是**引用名**,不是值。 */
export const DEFAULT_API_KEY_ENV = 'COINGECKO_API_KEY';

/** Key 在请求头里的名字:CoinGecko 的 demo 端点认这一个。 */
export const API_KEY_HEADER = 'x-cg-demo-api-key';

/**
 * 搜索/资料缓存的有效期。
 *
 * 公共端点按 IP 限速(免费档约 10–30 次/分钟,且会 429),而详情面板切 tab、
 * 重开面板都会重复读同一只币。10 分钟足够覆盖一次浏览,又不会让新币/改名
 * 在界面里长期缺席。
 */
export const CACHE_TTL_MS = 10 * 60_000;
