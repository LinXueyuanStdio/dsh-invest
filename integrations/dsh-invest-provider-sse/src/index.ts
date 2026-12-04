/**
 * 宿主半入口：把上交所 ETF 行情注册进核心的注册面。
 *
 * 一个面：`ctx.invest.provideVenues` —— 一份 manifest（catalog + history）。
 * 核心负责把它反投影成旧的 `Venue`，老消费者（图表 / 自选 / `/data/*`）不变。
 *
 * 本模块**不** value-import 核心（只 import type），也不被核心 import ——
 * 两侧只共享类型契约。核心不认识上交所；缺了这个包，图表里就没有 `SSE`。
 *
 * 当前是 M1：只有 REST 面，没有推送。推送要等 Hub 接管连接生命周期。
 *
 * @module dsh-invest-provider-sse
 */

import type { InvestHostCtx } from 'dsh-invest';
import { sseDatasets } from './host/datasets.ts';
import { sseManifests } from './shared/manifest.ts';

/**
 * 在 `ctx.effect` 里注册；effect 在回调之后抛错时显式撤销，避免注册活过插件生命周期。
 * @param ctx - 宿主 context（只需要 effect）。
 * @param label - effect 的诊断名。
 * @param register - 真正的注册；返回值就是它的 disposer。
 */
function registerVenueEffect(
  ctx: { effect(callback: () => (() => void) | void, label: string): unknown },
  label: string,
  register: () => (() => void) | undefined,
): void {
  let dispose: (() => void) | undefined;
  try {
    ctx.effect(() => {
      dispose = register();
      return dispose;
    }, label);
  } catch (error) {
    if (typeof dispose === 'function') dispose();
    throw error;
  }
}

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-provider-sse';

/**
 * 静态注入注册面。
 *
 * 用静态 `inject` 而不是动态的「形状再证 + 缺席告警」：provider 的全部用途就是
 * 注册，核心不在时保持 pending 是正确状态，不是需要降级的错误。
 */
export const inject = ['invest'];

/**
 * 插件入口。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx): void {
  // 注册随 provider 的 fiber 撤销；`provideVenues` 返回的 disposer 由它托管。
  registerVenueEffect(ctx, 'sse:venues', () => ctx.invest.provideVenues(
    sseManifests().map((manifest) => ({ ...manifest, plugin: name })),
  ));

  // 两个横截面 dataset：ETF 份额与 e 互动问答。老宿主没有这个注册面就少一块数据。
  ctx.effect(() => {
    if (typeof ctx.invest.provideDatasets !== 'function') return undefined;
    return ctx.invest.provideDatasets(
      sseDatasets().map((provider) => ({ ...provider, plugin: name })),
    );
  }, 'sse:datasets');
}
