/**
 * 账户视图派生字段的读取。
 *
 * `TradingAccount` 的 `venue` 由 `/trading/state` 按执行器注册表补；旧数据没有它，
 * 才回退到 `executorId` 的段。放进独立模块是为了让会话启动器不把 Vela 拉进依赖图。
 *
 * @module dsh-invest/client/trading-account
 */

import { venueOfExecutorId } from '../shared/trading/executor-id.ts';

/**
 * 账户的 venue（小写）。
 * @param account - 带 `executorId`（可选 `venue`）的行。
 * @returns venue；认不出时为空串。
 */
export function accountVenueOf(account: { readonly executorId: string; readonly venue?: string }): string {
  // 旧两段账户 id 的识别收在 `venueOfExecutorId` 一处，这里不再自己拆。
  const venue = account.venue ?? venueOfExecutorId(account.executorId);
  return venue.trim().toLowerCase();
}
