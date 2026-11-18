/**
 * 详情页的浏览埋点。
 *
 * 只记**用户点了哪个 tab**:深度 / 资讯 / 简介各是一条,配合 `ui.instrument.open`
 * 就能回答「大家看一只票时最常看哪一栏」。恢复上次 tab、agent 的 `detail.tab`
 * 动作不经过这里 —— 那些不是浏览行为。
 *
 * 同一 tab 不重复报:调用方在 setTab 前已经知道当前 tab。
 * @module dsh-invest/client/instrument/telemetry
 */

import { reportToHost } from '../diagnostics.ts';

/**
 * 报一次详情内 tab 切换。
 * @param instrumentId - 当前标的(`venue:ticker`)。
 * @param currentTab - 切换前的 tab id。
 * @param nextTab - 目标 tab id。
 */
export function reportDetailTab(instrumentId: string, currentTab: string, nextTab: string): void {
  if (instrumentId === '' || nextTab === currentTab) return;
  try {
    reportToHost('ui.instrument.tab', { instrument: instrumentId, tab: nextTab });
  } catch {
    /* 观测失败不影响功能 */
  }
}
