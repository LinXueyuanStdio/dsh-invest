/**
 * 键盘快捷键适配器。Vela 的 keymap 在自己的 keydown 上下文里调用；这里把 ctx 换成 api。
 * @module dsh-invest/client/chart/contributions/adapters/keymap
 */

import { domIdOf } from '../../../../shared/chart-contributions/ids.ts';
import type { ChartApi, ChartKeybindingContribution } from '../../../../shared/chart-contributions/types.ts';
import { guard } from './guard.ts';

/** Vela 的 keymap 注册面。 */
export interface KeymapSeam {
  register(desc: unknown): () => void;
}

/**
 * 注册一条快捷键。
 * @param contribution - 插件描述符。
 * @param deps - seam / api 工厂 / 诊断。
 * @returns 撤销注册。
 */
export function applyKeybinding(
  contribution: ChartKeybindingContribution,
  deps: { seam: KeymapSeam; apiFor(ctx: unknown): ChartApi; warn: (message: string) => void },
): () => void {
  const id = domIdOf(contribution.id);
  return deps.seam.register({
    id,
    keys: contribution.keys,
    when: (ctx: unknown): boolean => (contribution.when === undefined
      ? true
      : guard(`快捷键 ${id} when`, () => contribution.when!(deps.apiFor(ctx)), false, deps.warn)),
    run: (ctx: unknown): void => {
      const api = deps.apiFor(ctx);
      try {
        contribution.run(api);
      } catch (error) {
        deps.warn(`快捷键 ${id} run: ${String(error)}`);
        api.toast(String(error), 'error');
      }
    },
  });
}
