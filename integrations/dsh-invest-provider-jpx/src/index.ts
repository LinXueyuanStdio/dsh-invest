/**
 * 宿主半入口:把 JPX 的目录与 J-Quants 日线注册进核心。
 *
 * @module dsh-invest-provider-jpx
 */

import type { InvestHostCtx } from 'dsh-invest';
import { createProviderConfig } from './host/provider-config.ts';
import { PLUGIN_NAME } from './shared/descriptor.ts';
import { jpxManifests } from './shared/manifest.ts';

/** 插件名(宿主 loader 诊断用,必须与包名一致)。 */
export const name = PLUGIN_NAME;

/** 静态注入只有注册面 `invest`。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  ctx.effect(
    () => ctx.invest.provideVenues(
      jpxManifests({ credentials: () => ctx.invest.credentials }).map((manifest) => ({ ...manifest, plugin: PLUGIN_NAME })),
    ),
    'jpx:venues',
  );
  if (typeof ctx.invest.provideProviderConfig === 'function') {
    try {
      const backend = createProviderConfig(() => ctx.invest.credentials, () => process.env);
      ctx.effect(() => ctx.invest.provideProviderConfig!(backend), 'jpx:provider-config');
    } catch (error) {
      console.warn(`[${PLUGIN_NAME}] provider 配置未注册:${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
