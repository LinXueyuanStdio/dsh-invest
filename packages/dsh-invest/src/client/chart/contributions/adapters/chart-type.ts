/**
 * 图表类型（价格样式）适配器。
 *
 * `settings` 走核心镜像的 DSL 校验；`dataEngine` 的 host 被换成 `EngineApi`
 * （没有 `data: DataControl`），其余字段原样。
 *
 * @module dsh-invest/client/chart/contributions/adapters/chart-type
 */

import { describeError } from '../../../../shared/errors.ts';
import { domIdOf } from '../../../../shared/chart-contributions/ids.ts';
import { validateSettingsSection } from '../../../../shared/chart-contributions/settings.ts';
import type {
  ChartTypeContribution,
  EngineApi,
  SeriesEngine,
} from '../../../../shared/chart-contributions/types.ts';
import { iconRefOf } from './actions.ts';

/** Vela 的图表类型注册面（结构类型）。 */
export interface ChartTypeSeam {
  registerChartType(def: unknown): void;
}

/** 适配依赖。 */
export interface ChartTypeDeps {
  readonly seam: ChartTypeSeam;
  engineApiFor(ctx: unknown): EngineApi;
  readonly warn: (message: string) => void;
}

/** 空引擎：`dataEngine` 抛错时顶上，保证图上只是"没画东西"。 */
function emptyEngine(): SeriesEngine {
  return { start: () => {}, suspend: () => {}, resume: () => {}, stop: () => {} };
}

/**
 * 把图表类型贡献交给 Vela。
 * @param contribution - 插件描述符。
 * @param deps - seam / api 工厂 / 诊断。
 */
export function applyChartType(contribution: ChartTypeContribution, deps: ChartTypeDeps): void {
  const id = domIdOf(contribution.id);
  const def: Record<string, unknown> = { id };
  if (contribution.label !== undefined) def['label'] = contribution.label;
  if (contribution.icon !== undefined) def['icon'] = iconRefOf(contribution.icon);
  if (contribution.barTransform !== undefined) def['barTransform'] = contribution.barTransform;
  if (contribution.tickerModifier !== undefined) def['tickerModifier'] = contribution.tickerModifier;
  if (contribution.basePainting !== undefined) def['basePainting'] = contribution.basePainting;

  if (contribution.settings !== undefined) {
    const settings = validateSettingsSection(contribution.settings);
    if (settings === undefined) deps.warn(`图表类型 ${id} settings: 形状不合法，已忽略这一节`);
    else def['settings'] = settings;
  }

  if (contribution.dataEngine !== undefined) {
    const make = contribution.dataEngine;
    def['dataEngine'] = (): SeriesEngine => {
      let instance: SeriesEngine;
      try {
        instance = make();
      } catch (error) {
        deps.warn(`图表类型 ${id} dataEngine: ${describeError(error)}`);
        return emptyEngine();
      }
      return {
        start: (host: unknown) => { instance.start(deps.engineApiFor(host)); },
        suspend: () => { instance.suspend(); },
        resume: () => { instance.resume(); },
        stop: () => { instance.stop(); },
        onViewport: (range) => { instance.onViewport?.(range); },
        onBars: () => { instance.onBars?.(); },
        onSettings: (values) => { instance.onSettings?.(values); },
      };
    };
  }

  deps.seam.registerChartType(def);
}
