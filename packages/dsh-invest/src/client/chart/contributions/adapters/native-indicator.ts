/**
 * 原生指标适配器。
 *
 * Vela 的实例 `start(ctx, inputs)` 里的 `ctx` 带 `data: DataControl`；这里换成
 * `EngineApi`（只读行情端口），并把 `id` / `emit` / `setStatus` 一起交出去。
 * `inputsSchema` 走核心镜像的 DSL 校验。
 *
 * @module dsh-invest/client/chart/contributions/adapters/native-indicator
 */

import { describeError } from '../../../../shared/errors.ts';
import { domIdOf } from '../../../../shared/chart-contributions/ids.ts';
import { validateInputs } from '../../../../shared/chart-contributions/inputs.ts';
import type {
  EngineApi,
  NativeIndicatorContribution,
  NativeIndicatorInstance,
} from '../../../../shared/chart-contributions/types.ts';

/** Vela 的原生指标注册面（结构类型）。 */
export interface NativeIndicatorSeam {
  registerNativeIndicator(def: unknown): void;
}

/** 适配依赖。 */
export interface NativeIndicatorDeps {
  readonly seam: NativeIndicatorSeam;
  engineApiFor(ctx: unknown): EngineApi;
  readonly warn: (message: string) => void;
}

/** 空实例：`create()` 抛错时顶上。 */
function emptyInstance(): NativeIndicatorInstance {
  return {
    start: () => {}, onBars: () => {}, onViewport: () => {}, setInputs: () => {},
    suspend: () => {}, resume: () => {}, stop: () => {},
  };
}

/**
 * 把原生指标贡献交给 Vela。
 * @param contribution - 插件描述符。
 * @param deps - seam / api 工厂 / 诊断。
 */
export function applyNativeIndicator(
  contribution: NativeIndicatorContribution,
  deps: NativeIndicatorDeps,
): void {
  const type = contribution.type ?? domIdOf(contribution.id);
  const def: Record<string, unknown> = {
    type,
    title: contribution.title,
    paneHint: contribution.paneHint,
    overlay: contribution.overlay,
    inputsSchema: () => {
      const inputs = validateInputs(contribution.inputsSchema());
      if (inputs === undefined) {
        deps.warn(`原生指标 ${type} inputsSchema: 形状不合法，按空输入处理`);
        return [];
      }
      return inputs;
    },
    defaultInputs: () => contribution.defaultInputs(),
    create: (): NativeIndicatorInstance => {
      let instance: NativeIndicatorInstance;
      try {
        instance = contribution.create();
      } catch (error) {
        deps.warn(`原生指标 ${type} create: ${describeError(error)}`);
        return emptyInstance();
      }
      return {
        start: (ctx, inputs) => {
          const raw = ctx as {
            id?: string;
            emit?(output: unknown): void;
            setStatus?(status: 'loading' | 'live' | 'idle'): void;
          };
          instance.start({
            ...deps.engineApiFor(ctx),
            id: raw.id ?? type,
            emit: (output: unknown) => { raw.emit?.(output); },
            setStatus: (status) => { raw.setStatus?.(status); },
          }, inputs);
        },
        onBars: () => { instance.onBars(); },
        onViewport: (range) => { instance.onViewport(range); },
        setInputs: (inputs) => { instance.setInputs(inputs); },
        suspend: () => { instance.suspend(); },
        resume: () => { instance.resume(); },
        stop: () => { instance.stop(); },
      };
    },
  };
  if (contribution.shortTitle !== undefined) def['shortTitle'] = contribution.shortTitle;
  if (contribution.legend !== undefined) def['legend'] = contribution.legend;
  if (contribution.multiInstance !== undefined) def['multiInstance'] = contribution.multiInstance;
  if (contribution.reactsToViewport !== undefined) def['reactsToViewport'] = contribution.reactsToViewport;
  if (contribution.beta !== undefined) def['beta'] = contribution.beta;
  if (contribution.isSupported !== undefined) {
    def['isSupported'] = (symbol: string, data: unknown): boolean | Promise<boolean> => {
      try {
        const result = contribution.isSupported!({ ...deps.engineApiFor(data), symbol } as EngineApi);
        return result;
      } catch (error) {
        deps.warn(`原生指标 ${type} isSupported: ${describeError(error)}`);
        return true;
      }
    };
  }
  deps.seam.registerNativeIndicator(def);
}
