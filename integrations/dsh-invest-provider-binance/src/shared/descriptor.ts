/**
 * Binance 接线的身份与出厂参数。
 *
 * 字符串同时出现在三处:注册表 id、`/data/:venue/bars` 的 venue、图表标的
 * `BINANCE.HOST` 的 provider 段。只留一份字面量。
 *
 * 合并身份之后只剩两个源 id:合并后的 `binance` 与独立上游的 `binance-testnet`。
 *
 * @module dsh-invest-provider-binance/shared/descriptor
 */

/** 插件名(宿主 loader 诊断用)。 */
export const PLUGIN_NAME = 'dsh-invest-provider-binance';

/** 公开行情默认 origin(Binance 官方给的公共数据镜像)。 */
export const SPOT_DATA_BASE = 'https://data-api.binance.vision';

/** Spot 测试网 origin。 */
export const SPOT_TESTNET_BASE = 'https://testnet.binance.vision';

/** USDⓈ-M 永续 origin。 */
export const FUTURES_BASE = 'https://fapi.binance.com';

/** 交易所适配器 id。 */
export const EXCHANGE_ID = 'binance';

/** 源 id：合并后的主身份 + 独立的测试网。 */
export const SOURCE_IDS = {
  main: 'binance',
  testnet: 'binance-testnet',
} as const;
