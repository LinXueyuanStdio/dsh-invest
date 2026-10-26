/**
 * 浏览器半入口:把客户端引擎注册进核心提供的 `investIndicatorEngines`。
 *
 * 引擎同时提供批处理 `run` 与 `velaEngine()`;Vela 引擎懒构造,所以「注册了但
 * 没打开图表」不会白起一个 Worker。
 *
 * 本模块**不** value-import 核心,也不被核心 import。
 * @module dsh-invest-pine/client
 */

import { createPineEngine } from './engine.ts';
import { registerEngine, type CtxLike } from '../shared/register.ts';

/** 插件名(客户端 loader 诊断用)。 */
export const name = 'dsh-invest-pine';

/**
 * 浏览器半的挂载入口。
 * @param ctx - 浏览器插件 context。
 */
export function apply(ctx: CtxLike): void {
  registerEngine(ctx, {
    label: 'pine:client',
    create: () => createPineEngine(),
  });
}
