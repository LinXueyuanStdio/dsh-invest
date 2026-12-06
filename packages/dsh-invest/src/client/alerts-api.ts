/**
 * `ctx.invest.alerts` 的窄门面：端口要等 `connection` 到位才装得上，所以每次订阅
 * 时再解析，而不是构造时抓一个值。
 *
 * @module dsh-invest/client/alerts-api
 */

import type { InvestAlertsApi } from './invest/types.ts';
import type { AlertsPort } from './mux/port.ts';

/** 造一个预警订阅面。 */
export function createInvestAlertsApi(options: { readonly port: () => AlertsPort | undefined }): InvestAlertsApi {
  return {
    subscribe(key, handlers) {
      const port = options.port();
      if (port === undefined) return undefined;
      return port.subscribe(key, handlers);
    },
  };
}
