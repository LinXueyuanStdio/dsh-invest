/**
 * 下单界面的插件注册面。
 *
 * 默认的 `Ticket` 只覆盖“标的/方向/类型/数量/价格/止盈止损”这一通用形状。
 * 预测市场、期权、券商算法单等 executor 的字段并不相同，所以 provider 可以
 * 按 `(pluginId, kind)` 注册自己的表单组件；没有注册时回退到通用 Ticket。
 *
 * 注册是进程内、幂等的：同一个键重复注册会抛错，避免两个插件静默覆盖。
 */

import type { ComponentType } from 'react';
import type { TicketProps } from './Ticket.tsx';

/** executor 下单组件的入参；与默认 Ticket 相同，插件可忽略不需要的字段。 */
export type TicketVariantProps = TicketProps;

/** 一个按 executor 解析的下单界面。`kind` 缺席表示该 plugin 的所有市场。 */
export interface TicketVariant {
  readonly pluginId: string;
  readonly kind?: string;
  readonly Component: ComponentType<TicketVariantProps>;
}

const variants = new Map<string, TicketVariant>();

function keyOf(pluginId: string, kind: string | undefined): string {
  return `${pluginId}\u0000${kind ?? '*'}`;
}

/**
 * 注册一个下单界面。
 * @param variant - provider 的实现；后注册同键会抛错。
 * @returns disposer；重复调用幂等。
 */
export function registerTicketVariant(variant: TicketVariant): () => void {
  const key = keyOf(variant.pluginId, variant.kind);
  if (variants.has(key)) throw new Error(`duplicate-ticket-variant: ${variant.pluginId}/${variant.kind ?? '*'}`);
  variants.set(key, variant);
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    variants.delete(key);
  };
}

/** 精确 kind 优先，其次 plugin 通配，最后 undefined（调用方回退到通用 Ticket）。 */
export function resolveTicketVariant(pluginId: string, kind: string | undefined): ComponentType<TicketVariantProps> | undefined {
  return variants.get(keyOf(pluginId, kind))?.Component ?? variants.get(keyOf(pluginId, undefined))?.Component;
}

/** 测试/诊断用：当前已注册的键。 */
export function ticketVariantKeys(): readonly string[] {
  return [...variants.keys()];
}
