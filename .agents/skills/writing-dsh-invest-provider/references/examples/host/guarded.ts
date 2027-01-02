/** 在已有入口的 ctx.effect 中包一层注册错误隔离，保留原来的卸载函数。 */
import type { InvestHostCtx, InvestLogger } from 'dsh-invest';

/** 宿主 logger 的结构探测；没有就退回 console（子插件不 value-import 核心的 logger）。 */
function loggerOf(ctx: InvestHostCtx): (message: string) => void {
  const holder = ctx as unknown as {
    logger?: (ns: string) => Partial<InvestLogger> & { warn?: (m: string) => void };
  };
  const logger = holder.logger?.('dsh-invest-provider-acme');
  const warn = logger?.warn;
  return (message) => {
    if (typeof warn === 'function') warn.call(logger, message);
    else (globalThis as { console?: { warn(line: string): void } }).console?.warn(message);
  };
}

export function registerSafely(ctx: InvestHostCtx, register: () => () => void): void {
  const warn = loggerOf(ctx);
  ctx.effect(() => {
    try {
      return register();
    } catch {
      warn('dsh-invest-provider-acme 注册失败，请核对 venue 声明');
      return undefined;
    }
  }, 'acme:venues');
}
