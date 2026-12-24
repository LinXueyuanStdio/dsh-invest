/**
 * CoinGlass 对行情页「加密衍生品」场景的自荐。
 *
 * 每个绑定只声明「我用哪个 dataset 供哪个场景」；场景的载荷契约与 validator 归
 * `dsh-invest-market` 所有，不在这里重复。
 *
 * 这里**不**给 `available`：场景的可用性检查拿不到 workspace，而用户的 Key 可能只
 * 写在当前工作区的 `.env` 里。缺 Key 时读取会给出 `unconfigured`，卡片照常隐藏。
 *
 * @module dsh-invest-provider-coinglass/host/bindings
 */

import type { SceneBinding } from 'dsh-invest';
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
