/**
 * 浏览器半入口：注册本提供方的执行器界面。
 */
import { registerKalshiExecutorUi } from './executor-ui.tsx';

export const name = 'dsh-invest-provider-kalshi';

export function apply(ctx: { readonly effect?: (fn: () => () => void, label?: string) => void }): void {
  registerKalshiExecutorUi(ctx);
}
