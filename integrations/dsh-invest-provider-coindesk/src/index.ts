/**
 * 宿主半入口:把 CoinDesk 的通用加密资讯注册进核心的微内核。
 *
 * 标的详情按币种取新闻，首页「加密」频道订阅整份 RSS。
 *
 * @module dsh-invest-provider-coindesk
 */

import { headlines } from './host/detail.ts';
import type { InvestHostCtx } from 'dsh-invest';
import { LOG_PREFIX, PLUGIN_NAME } from './shared/descriptor.ts';
import { coindeskManifest } from './shared/manifest.ts';

/** 本次 apply 的 logger;宿主没提供时退回 console 后备。 */
function logOf(ctx: unknown, name: string): { warn(message: string): void; info(message: string): void } {
  const source = (ctx as { logger?: unknown } | undefined)?.logger;
  let named: { warn?(message: string): void; info?(message: string): void } | undefined;
  if (typeof source === 'function') {
    try {
      named = (source as (n?: string) => { warn?(message: string): void; info?(message: string): void })(name);
    } catch {
      named = undefined;
    }
  }
  return {
    warn: (message) => { if (named?.warn) named.warn(message); else console.warn(`[${name}] ${message}`); },
    info: (message) => { if (named?.info) named.info(message); else console.info(`[${name}] ${message}`); },
  };
}

export const name = PLUGIN_NAME;
export const inject = ['invest'];

export function apply(ctx: InvestHostCtx): void {
  const log = logOf(ctx, name);

  // 详情和首页独立注册。effect 在回调之后抛错时，撤销已经生效的注册。
  function register(label: string, provide: () => () => void): boolean {
    let dispose: (() => void) | undefined;
    try {
      ctx.effect(() => (dispose = provide()), label);
      return true;
    } catch (error) {
      dispose?.();
      log.warn(`${LOG_PREFIX} ${label} 注册失败：${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  register('coindesk:detail', () => ctx.invest.provideVenue({ ...coindeskManifest(), plugin: name }));
  if (!register(headlines.id, () => ctx.invest.provideDataset(headlines))) return;
  const scene = 'home:crypto-news:coindesk';
  register(scene, () => ctx.invest.provideSceneBinding({ scene, sceneVersion: 1, source: headlines.id, plugin: name }));
}
