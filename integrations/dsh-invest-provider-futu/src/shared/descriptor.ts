/** Futu OpenD（WebSocket）的身份与协议常量。事实见 docs/protocol.md。 */

export const PLUGIN_NAME = 'dsh-invest-provider-futu';
export const SOURCE_ID = 'futu';
export const SOURCE_LABEL = { zh: 'Futu 港股/美股/A 股', en: 'Futu HK/US/CN' } as const;
export const SOURCE_DESCRIPTION = {
  zh: 'FutuOpenD 本地网关：港股 / 美股 / A 股分钟与日线（需要本机 OpenD 与行情权限）',
  en: 'FutuOpenD local gateway: HK/US/CN intraday and daily bars (needs local OpenD and quote entitlement)',
} as const;
export const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '1d'] as const;
/** 单次最多 1000 根。 */
export const PAGE_SIZE = 1000;
/** 契约周期 → KLType。 */
export const KL_TYPE = {
  '1m': 1,
  '5m': 6,
  '15m': 7,
  '30m': 8,
  '1h': 9,
  '1d': 2,
} as const;
/** OpenD 的 WebSocket 默认端口。 */
export const DEFAULT_WS_URL = 'ws://127.0.0.1:33333';
export const CMD_INIT = 1001;
export const CMD_KEEP_ALIVE = 1004;
export const CMD_SUB = 3001;
export const CMD_TICKER = 3010;
export const CMD_ORDER_BOOK = 3012;
export const CMD_HISTORY_KL = 3103;
export const CMD_STATIC_INFO = 3202;
/** 请求头 20 字节、响应头 44 字节（见 docs/protocol.md）。 */
export const RESPONSE_HEADER_BYTES = 44;
