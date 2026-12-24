/**
 * CoinGlass provider 的身份与协议常量。
 *
 * @module dsh-invest-provider-coinglass/shared/descriptor
 */

/** 插件 / npm 包名。 */
export const PLUGIN_NAME = 'dsh-invest-provider-coinglass';

/** CoinGlass API v4 的 origin。 */
export const API_BASE = 'https://open-api-v4.coinglass.com';

/** 凭据引用名；读工作区 `.env`、启动环境与官方凭据域都用它。 */
export const CREDENTIAL_ENV = 'COINGLASS_API_KEY';

/** REST 鉴权头；Key 不进 URL / query。 */
export const API_KEY_HEADER = 'CG-API-KEY';

/** 出站请求的 User-Agent。 */
export const USER_AGENT = 'dsh-invest-provider-coinglass/0.1 (+https://github.com/LinXueyuanStdio/dsh-invest)';

/** CoinGlass API Terms §5 要求的署名。 */
export const ATTRIBUTION = 'Data Source: CoinGlass';

/** 配置与状态列表里的供应方展示名。 */
export const SOURCE_LABEL = { zh: 'CoinGlass', en: 'CoinGlass' } as const;
