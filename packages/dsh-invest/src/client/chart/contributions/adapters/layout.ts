/**
 * 布局预设适配器：纯数据直传。
 * @module dsh-invest/client/chart/contributions/adapters/layout
 */

import type { ChartLayoutContribution } from '../../../../shared/chart-contributions/types.ts';

/**
 * 注册一个布局。
 * @param contribution - 插件描述符。
 * @param deps - seam / 诊断。
 */
export function applyLayout(
  contribution: ChartLayoutContribution,
  deps: { seam: { registerLayout(definition: unknown): void }; warn: (message: string) => void },
): void {
  deps.seam.registerLayout(contribution.definition);
}
