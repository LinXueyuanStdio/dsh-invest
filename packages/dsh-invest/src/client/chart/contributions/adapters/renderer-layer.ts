/**
 * 渲染层适配器 —— **唯一没有 api 的接缝**。
 *
 * Vela 的 `create()` 无参、注册表全局，核心判断不出被哪张图挂载，所以这里不做
 * 任何注入：插件拿到的是它自己的 canvas 与 `RendererLayerArgs`（纯数据）。
 *
 * 代价写在契约里（spec §5.3）：它会在同页**每一张** Vela 上挂一份，包括权益
 * 曲线；没有数据时必须画空。
 *
 * @module dsh-invest/client/chart/contributions/adapters/renderer-layer
 */

import { describeError } from '../../../../shared/errors.ts';
import { domIdOf } from '../../../../shared/chart-contributions/ids.ts';
import type { ChartLayerContribution } from '../../../../shared/chart-contributions/types.ts';

/** Vela 的渲染层注册面（结构类型）。 */
export interface RendererLayerSeam {
  registerRendererLayer(def: unknown): void;
}

/** 兜底实例：什么都不画。 */
const EMPTY = {
  mount: () => {},
  render: () => {},
  animating: () => false,
};

/**
 * 把渲染层贡献交给 Vela。
 * @param contribution - 插件描述符。
 * @param deps - seam / 诊断。
 */
export function applyLayer(
  contribution: ChartLayerContribution,
  deps: { seam: RendererLayerSeam; warn: (message: string) => void },
): void {
  const id = domIdOf(contribution.id);
  const make = contribution.create;
  const def: Record<string, unknown> = {
    id,
    create: () => {
      try {
        return make();
      } catch (error) {
        deps.warn(`渲染层 ${id}: ${describeError(error)}`);
        return EMPTY;
      }
    },
  };
  if (contribution.placement !== undefined) def['placement'] = contribution.placement;
  if (contribution.repaintOnCursor !== undefined) def['repaintOnCursor'] = contribution.repaintOnCursor;
  deps.seam.registerRendererLayer(def);
}
