/**
 * 宿主半入口:把腾讯 A 股 / 指数行情注册进核心的微内核。
 *
 * 四个面:
 *  · `ctx.invest.provideVenues` —— 公开 K 线 venue(图表 / 自选 / 标的目录)
 *  · `lake 切面` —— 日线历史采集驱动
 *  · `ctx.invest.provideDatasets` —— 指数快照与两市成交额趋势
 *  · `ctx.investHomeCards` —— 首页发现页「成交趋势」卡的宿主元数据(动态注入)
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 * 核心不认识腾讯;缺了这个包,图表里就没有 `TENCENT`,湖里也没有
 * `tencent/stock` 这一格。
 *
 * @module dsh-invest-provider-tencent-finance
 */

import type { InvestHostCtx } from 'dsh-invest';
import type { HomeCardRegistration } from 'dsh-invest-home';
import { tencentCardRegistrations, tencentDatasets } from './host/datasets.ts';
import { tencentManifests } from './shared/manifest.ts';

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

/** 插件名(宿主 loader 诊断用)。 */
export const name = 'dsh-invest-provider-tencent-finance';

/** 注册面是静态依赖；首页卡片服务仍动态注入（它可以缺席）。 */
export const inject = ['invest'];

/** 注入回调拿到的窄面：cordis 的 `ctx.inject(deps, cb)` 只给 `get`。 */
interface InjectedCtx {
  get(name: string): unknown;
}

/** 宿主半的 ctx 最小切面（invest 是静态依赖，卡片服务可选）。 */
export interface HostCtx {
  readonly invest: InvestHostCtx['invest'];
  effect(fn: () => (() => void) | void, label?: string): unknown;
  inject?(
    deps: readonly string[],
    fn: (injected: InjectedCtx) => (() => void) | void,
  ): { dispose?: () => void } | void;
}

/** `ctx.investHomeCards` 的最小面。 */
interface HomeCardsLike {
  register(card: HomeCardRegistration): () => void;
}

/** 收窄 `ctx.investHomeCards`；没有 `register` 就当没有这个服务。 */
function homeCardsOf(value: unknown): HomeCardsLike | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as { register?: unknown };
  return typeof record.register === 'function' ? value as HomeCardsLike : undefined;
}

/**
 * 插件入口。
 *
 * 各注册面彼此独立、各自可缺席:缺任何一个服务都不该把宿主启动链拖下去。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: HostCtx): void {
  // 行情源：一份 manifest（catalog + history），注册随 provider fiber 撤销。
  registerVenueEffect(ctx, 'tencent:venues', () => ctx.invest.provideVenues(
    tencentManifests().map((manifest) => ({ ...manifest, plugin: name })),
  ));

  // 横截面数据与 venue 是两套身份（没有标的/周期轴），分两次注册；
  // 老宿主没有这个面时跳过，不影响 K 线。
  const provideDatasets = ctx.invest.provideDatasets;
  if (typeof provideDatasets === 'function') {
    registerVenueEffect(ctx, 'tencent:datasets', () => provideDatasets.call(ctx.invest, tencentDatasets()));
  }

  // 首页发现页的「成交趋势」卡：卡片服务由首页提供，比核心晚到也照样接上；
  // 缺席只少一张卡，不影响 K 线/目录/湖。
  try {
    ctx.inject?.(['investHomeCards'], (injected) => {
      const cards = homeCardsOf(injected.get('investHomeCards'));
      if (cards === undefined) return;
      try {
        registerVenueEffect(ctx, 'tencent:cards', () => {
          const disposers = tencentCardRegistrations().map((card) => cards.register(card));
          return () => {
            for (const dispose of [...disposers].reverse()) {
              try {
                dispose();
              } catch {
                // 已撤销（重挂/宿主先行清理）；清理链不能因此中断。
              }
            }
          };
        });
      } catch {
        // 卡片注册失败只少一张卡，不影响行情。
      }
    });
  } catch {
    // 老宿主没有动态注入：卡片停在内置占位，不影响行情。
  }
}
