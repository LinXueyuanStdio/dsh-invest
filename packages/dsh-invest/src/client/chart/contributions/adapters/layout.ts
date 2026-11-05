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
  deps: {
    seam: { registerLayout(definition: unknown): void; unregisterLayout?(id: string): void };
    warn: (message: string) => void;
  },
): () => void {
  deps.seam.registerLayout(contribution.definition);
  const id = typeof contribution.definition === 'object' && contribution.definition !== null
    ? (contribution.definition as { id?: unknown }).id
    : undefined;
  return () => {
    if (typeof id === 'string' && id !== '') deps.seam.unregisterLayout?.(id);
  };
}
