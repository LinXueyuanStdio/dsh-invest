/**
 * 账户视图派生字段的读取。
 *
 * `TradingAccount` 的 `venue` 由 `/trading/state` 按执行器注册表补；旧数据没有它，
 * 才回退到 `executorId` 的段。放进独立模块是为了让会话启动器不把 Vela 拉进依赖图。
 *
 * @module dsh-invest/client/trading-account
 */

import { parseExecutorId } from '../shared/trading/executor-id.ts';

/**
 * 账户的 venue（小写）。
 * @param account - 带 `executorId`（可选 `venue`）的行。
 * @returns venue；认不出时为空串。
 */
export function accountVenueOf(account: { readonly executorId: string; readonly venue?: string }): string {
  const id = account.executorId.trim();
  const parsed = parseExecutorId(id);
  // 旧账户是两段 `<venue>:<market>`：没有模式前缀，但首段仍是 venue。
  const legacy = parsed.mode === undefined ? id.split(':') : [];
  const venue = account.venue ?? (legacy.length === 2 ? legacy[0]! : parsed.venue);
  return venue.trim().toLowerCase();
}
