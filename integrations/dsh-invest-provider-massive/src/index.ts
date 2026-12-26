/**
 * 宿主半入口：把 Massive 的数据注册进核心的微内核。
 *
 * 三块各自注册，一块坏了不该拖垮另外两块：
 *  · `ctx.invest.provideVenues` —— 美股、指数、外汇、加密、期货、期权六个 venue；
 *  · `ctx.invest.provideDatasets` —— 宏观、公司行动、财务、期权、期货与汇率的 dataset；
 *  · `ctx.invest.provideProviderConfig` —— 一行 secret 字段，写进官方凭据域。
 *
 * 本模块**不** value-import 核心，也不被核心 import —— 两侧只共享类型契约。
 */

import type { InvestHostCtx } from 'dsh-invest';
import { readFeed, readPlan, type ConfigInput } from './config.ts';
import type { MassiveAuthOptions } from './host/auth.ts';
import { datasetSpecs, massiveDatasets } from './host/datasets/index.ts';
import { createTokenGate } from './host/gate.ts';
import { createProviderConfig, type CredentialFace } from './host/provider-config.ts';
import {
  FREE_LIMIT,
  GATE_CATALOG_WAIT_MS,
  GATE_WAIT_MS,
  GATE_WINDOW_MS,
  PAID_LIMIT,
  PLUGIN_NAME,
} from './shared/descriptor.ts';
import { massiveManifests } from './shared/manifest.ts';

/** 本次 apply 的 logger；宿主没提供时退回 console 后备。 */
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

/** 插件名（宿主 loader 诊断用）。 */
export const name = PLUGIN_NAME;

export { Config, readPlan } from './config.ts';
export type { ConfigInput, MassivePlan } from './config.ts';

/** 行情、详情、dataset 与配置都挂在 `ctx.invest` 上。 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 * @param config - loader 行配置（配额档）。
 */
export function apply(ctx: InvestHostCtx, config?: ConfigInput): void {
  const log = logOf(ctx, PLUGIN_NAME);
  const plan = readPlan(config);
  const gate = createTokenGate({
    limit: plan === 'paid' ? PAID_LIMIT : FREE_LIMIT,
    windowMs: GATE_WINDOW_MS,
    waitMs: GATE_WAIT_MS,
    catalogWaitMs: GATE_CATALOG_WAIT_MS,
    now: () => Date.now(),
  });
  const auth: MassiveAuthOptions = {
    credentials: () => ctx.invest.credentials,
    environment: () => process.env,
  };

  ctx.effect(
    () => ctx.invest.provideVenues(
      massiveManifests({
        auth, gate, paid: plan === 'paid', stream: readFeed(config), optionUnderlyings: config?.optionUnderlyings,
      }).map((manifest) => ({ ...manifest, plugin: PLUGIN_NAME })),
    ),
    'massive:venues',
  );

  ctx.effect(() => {
    if (typeof ctx.invest.provideDatasets !== 'function') {
      log.warn('invest 没有 provideDatasets：Massive 的 dataset 未注册（行情与详情不受影响）。');
      return undefined;
    }
    return ctx.invest.provideDatasets(
      massiveDatasets({ auth, gate }).map((provider) => ({ ...provider, plugin: PLUGIN_NAME })),
    );
  }, 'massive:datasets');

  if (typeof ctx.invest.provideProviderConfig === 'function') {
    try {
      const backend = createProviderConfig(
        () => ctx.invest.credentials as unknown as CredentialFace | undefined,
        () => process.env,
      );
      ctx.effect(() => ctx.invest.provideProviderConfig!(backend), 'massive:provider-config');
    } catch (error) {
      log.warn(`Massive 配置卡片未注册：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  log.info(`数据源 massive 已注册（Key: MASSIVE_API_KEY；配额档 ${plan}；六个 venue + ${datasetSpecs().length} 个 dataset）`);
}
