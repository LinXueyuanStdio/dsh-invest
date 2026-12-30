/**
 * 宿主半入口：把 CoinGlass 的加密衍生品指标注册进核心的微内核。
 *
 * 两个面，各自注册：`ctx.invest.provideDatasets` 基础和扩展只读 dataset；
 * `ctx.invest.provideProviderConfig` 一枚 `COINGLASS_API_KEY` 的 secret 字段。
 *
 * 本模块不 value-import 核心，也不被核心 import —— 两侧只共享类型契约。
 *
 * @module dsh-invest-provider-coinglass
 */

import type { InvestHostCtx } from 'dsh-invest';
import { COINGLASS_SCENE_BINDINGS } from './host/bindings.ts';
import { coinglassDatasets } from './host/datasets.ts';
import { coinglassExtendedDatasets } from './host/extended.ts';
import { createCoinglassGate } from './host/gate.ts';
import { registerProviderConfig } from './host/provider-config.ts';
import { PLUGIN_NAME } from './shared/descriptor.ts';

/** 插件名（宿主 loader 诊断用）。 */
export const name = PLUGIN_NAME;

/** 注册面是静态依赖：缺 `invest` 就装不了。 */
export const inject = ['invest'];

/** 本次 apply 的 logger；宿主没提供时退回 console 后备。 */
function warnOf(ctx: unknown): (message: string) => void {
  const source = (ctx as { logger?: unknown } | undefined)?.logger;
  let named: { warn?: (message: string) => void } | undefined;
  if (typeof source === 'function') {
    try {
      named = (source as (n?: string) => { warn?: (message: string) => void })(PLUGIN_NAME);
    } catch {
      named = undefined;
    }
  }
  return (message) => {
    if (named?.warn) named.warn(message);
    else console.warn(`[${PLUGIN_NAME}] ${message}`);
  };
}

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  const gate = createCoinglassGate();
  const auth = { credentials: () => ctx.invest.credentials, environment: () => process.env };
  ctx.effect(() => ctx.invest.provideDatasets(
    [...coinglassDatasets({ auth, gate }), ...coinglassExtendedDatasets({ auth, gate })]
      .map((provider) => ({ ...provider, plugin: PLUGIN_NAME })),
  ), 'coinglass:datasets');
  if (typeof ctx.invest.provideSceneBinding === 'function') {
    ctx.effect(() => {
      const disposers = COINGLASS_SCENE_BINDINGS.map((binding) => ctx.invest.provideSceneBinding!(binding));
      return () => {
        for (const dispose of disposers) {
          if (typeof dispose === 'function') dispose();
        }
      };
    }, 'coinglass:scenes');
  }
  registerProviderConfig(ctx, warnOf(ctx));
}
