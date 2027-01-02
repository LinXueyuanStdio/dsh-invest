/**
 * CoinGlass 对行情页「加密衍生品」场景的自荐。
 *
 * 每个绑定只声明「我用哪个 dataset 供哪个场景」；场景的载荷契约与 validator 归
 * `dsh-invest-market` 所有，不在这里重复。
 *
 * 绑定注册时接入与 dataset 相同的凭据面，每次选源都按当前工作区判断。
 *
 * @module dsh-invest-provider-coinglass/host/bindings
 */

import type { SceneBinding } from 'dsh-invest';
import { resolveKey, type CoinglassAuthOptions } from './auth.ts';
import { PLUGIN_NAME } from '../shared/descriptor.ts';
import {
  BASIS_DATASET,
  EXCHANGE_BALANCE_LIST_DATASET,
  EXCHANGE_RANK_DATASET,
  ETF_FLOWS_DATASET,
  LONG_SHORT_RATIO_DATASET,
  LIQUIDATION_COINS_DATASET,
  OPTION_MAX_PAIN_DATASET,
  PAIRS_MARKETS_DATASET,
} from '../shared/datasets.ts';

/** 八个市场场景（与 `dsh-invest-market` 的声明一一对应）。 */
export const COINGLASS_SCENE_BINDINGS: readonly SceneBinding[] = [
  { scene: 'market:crypto-liquidation-rank', sceneVersion: 1, source: LIQUIDATION_COINS_DATASET, plugin: PLUGIN_NAME },
  { scene: 'market:crypto-exchange-rank', sceneVersion: 1, source: EXCHANGE_RANK_DATASET, plugin: PLUGIN_NAME },
  { scene: 'market:crypto-perp-pairs', sceneVersion: 1, source: PAIRS_MARKETS_DATASET, plugin: PLUGIN_NAME },
  { scene: 'market:crypto-long-short', sceneVersion: 1, source: LONG_SHORT_RATIO_DATASET, plugin: PLUGIN_NAME },
  { scene: 'market:crypto-etf-flows', sceneVersion: 1, source: ETF_FLOWS_DATASET, plugin: PLUGIN_NAME },
  { scene: 'market:crypto-max-pain', sceneVersion: 1, source: OPTION_MAX_PAIN_DATASET, plugin: PLUGIN_NAME },
  { scene: 'market:crypto-exchange-balance', sceneVersion: 1, source: EXCHANGE_BALANCE_LIST_DATASET, plugin: PLUGIN_NAME },
  { scene: 'market:crypto-basis', sceneVersion: 1, source: BASIS_DATASET, plugin: PLUGIN_NAME },
];

/** 旧宿主无参调用时无法判断工作区 .env，保留候选，等 dataset 读取时再校验。 */
export function coinglassSceneBindings(auth: CoinglassAuthOptions): readonly SceneBinding[] {
  const available: SceneBinding['available'] = async ctx => {
    if (ctx === undefined) return true;
    return (await resolveKey({
      ...auth, ...(ctx.workspace === undefined ? {} : { workspaceRoot: ctx.workspace }),
    })) !== undefined;
  };
  return COINGLASS_SCENE_BINDINGS.map(binding => ({ ...binding, available }));
}
