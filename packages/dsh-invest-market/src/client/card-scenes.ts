import { SCENE_A_SHARE_INDICES, SCENE_CRYPTO_TOP, SCENE_BREADTH, SCENE_INDEX_VALUATION } from '../shared/scenes.ts';
import { GLOBAL } from '../shared/global-scenes.ts';
import { SCENE_LHB } from '../shared/lhb-scene.ts';
import { SCENE_LIMIT_UP } from '../shared/limit-up-scene.ts';
import { SCENE_MARGIN } from '../shared/margin-scene.ts';
import { SCENE_LOCKUP } from '../shared/lockup-scene.ts';
import {
  SCENE_MARKET_CAPITAL_FLOW,
  SCENE_MARKET_HOT_SECTORS,
  SCENE_MARKET_HOTSPOTS,
  SCENE_MARKET_TURNOVER,
} from '../shared/live-scenes.ts';
import { SCENE_A_SHARE_MOVERS } from '../shared/movers-scene.ts';
import {
  SCENE_FUTURES,
  SCENE_CRYPTO_GLOBAL,
  SCENE_HK_MOVERS,
  SCENE_US_MOVERS,
  SCENE_INTRADAY_TRENDS,
  SCENE_LIMIT_POOLS,
  SCENE_SECTOR_FLOW,
} from '../shared/surface-scenes.ts';
import { SCENE_DISTRIBUTION } from '../shared/distribution-scene.ts';
import { SCENE_SIZE_STYLE } from '../shared/size-scene.ts';
import { SCENE_LIMIT_UP_REVIEW } from '../shared/limit-up-review-scene.ts';
import { SIGNAL } from '../shared/a-share-signals.ts';
import { CLOSES } from '../shared/closing-prices.ts';
import { heatScene } from '../shared/heat.ts';
import { TAKER_FLOW_SCENE, predictionScene } from '../shared/prediction-scenes.ts';
import {
  SCENE_WORLD_INDICES,
  SCENE_HK_QUOTES,
  SCENE_US_QUOTES,
  SCENE_ETF_RANKING,
  SCENE_CONVERTIBLE_RANKING,
} from '../shared/board-scenes.ts';
import { SCENE_CONSTITUENT_QUOTES, SCENE_FUND_PROFILE, SCENE_FUND_NET_VALUE } from '../shared/instrument-scenes.ts';
import {
  SCENE_CRYPTO_LIQUIDATION_RANK,
  SCENE_CRYPTO_EXCHANGE_RANK,
  SCENE_CRYPTO_PERP_PAIRS,
  SCENE_CRYPTO_LONG_SHORT,
  SCENE_CRYPTO_ETF_FLOWS,
  SCENE_CRYPTO_MAX_PAIN,
  SCENE_CRYPTO_EXCHANGE_BALANCE,
  SCENE_CRYPTO_BASIS,
} from '../shared/crypto-derivative-scenes.ts';
import { FLOW_SCENE } from '../shared/etf-flow.ts';
import { CROSS_ASSET_IDS, crossAssetSceneId } from '../shared/cross-asset-scenes.ts';

/** 每张可配置卡的主场景和附加场景。多张卡可共享同一帧，按参数区分榜单。 */
export const CARD_SCENES = {
  'global.cross-asset': CROSS_ASSET_IDS.map(crossAssetSceneId),
  'global.clock': [GLOBAL.hours],
  'global.heat': [SCENE_WORLD_INDICES, GLOBAL.indices, GLOBAL.regional, SCENE_HK_QUOTES],
  'global.indices': [SCENE_WORLD_INDICES, GLOBAL.indices, GLOBAL.regional, SCENE_HK_QUOTES],
  'global.futures': [SCENE_FUTURES, GLOBAL.asia, GLOBAL.contracts, GLOBAL.russell],
  'global.cny': [GLOBAL.fx, GLOBAL.fixing],
  'global.fx': [GLOBAL.fx],
  'global.bonds': [GLOBAL.curve, 'market:yield-curves', GLOBAL.euro],
  'global.curve': [GLOBAL.curve],
  'global.commodities': [SCENE_FUTURES, GLOBAL.asia, GLOBAL.contracts],
  'global.coins': [SCENE_CRYPTO_TOP],
  'global.cryptoStats': [SCENE_CRYPTO_GLOBAL],
  'global.rank': [SCENE_WORLD_INDICES, GLOBAL.indices, GLOBAL.regional, SCENE_HK_QUOTES, GLOBAL.returns],
  'global.compare': [GLOBAL.returns],
  'global.risk': [GLOBAL.returns],
  'global.policy': [GLOBAL.policy],
  'global.overnight': [GLOBAL.overnight],
  'global.shibor': [GLOBAL.shibor],
  'global.bondSpread': [GLOBAL.curve, 'market:yield-curves'],
  'global.tech': [SCENE_US_QUOTES],
  'global.chinaStocks': [SCENE_US_QUOTES],
  'global.valuation': [SCENE_INDEX_VALUATION, GLOBAL.official],
  'global.etfs': [SCENE_CONSTITUENT_QUOTES, GLOBAL.funds],
  'global.goldPositions': [GLOBAL.positions],
  'global.etfFlows': [GLOBAL.funds],
  'global.sectors': [GLOBAL.sectors],
  'global.breadth': [SCENE_BREADTH, SCENE_HK_QUOTES, SCENE_US_QUOTES],
  'global.economies': [GLOBAL.macro],
  'global.correlation': [GLOBAL.returns],
  'global.ratios': [GLOBAL.returns],
  'global.metalPositions': [GLOBAL.positions, GLOBAL.metals],
  'global.metalStocks': [GLOBAL.stocks],
  'global.holidays': [GLOBAL.hours],
  'global.earnings': [GLOBAL.earnings],
  'global.events': [GLOBAL.events],
  'global.usGainers': [SCENE_US_MOVERS],
  'global.usLosers': [SCENE_US_MOVERS],
  'global.hkGainers': [SCENE_HK_MOVERS],
  'global.hkLosers': [SCENE_HK_MOVERS],
  'a-share.indices': [SCENE_A_SHARE_INDICES, SCENE_INTRADAY_TRENDS, CLOSES.index],
  'a-share.breadth': [SCENE_BREADTH],
  'a-share.turnover': [SCENE_MARKET_TURNOVER],
  'a-share.timeline': ['market:limit-timeline', SCENE_LIMIT_POOLS, SCENE_INTRADAY_TRENDS],
  'a-share.activity': [SCENE_LIMIT_POOLS, 'market:limit-timeline', SCENE_A_SHARE_MOVERS, 'market:anomalies', 'instrument:constituent-quotes'],
  'a-share.leaders': [SCENE_MARKET_HOTSPOTS],
  'a-share.heat': [heatScene.id],
  'a-share.distribution': [SCENE_DISTRIBUTION],
  'a-share.size-style': [SCENE_SIZE_STYLE],
  'a-share.sentiment': [SCENE_LIMIT_POOLS],
  'a-share.limit-review': [SCENE_LIMIT_UP_REVIEW],
  'a-share.flows': [FLOW_SCENE, SIGNAL.north, SCENE_MARKET_TURNOVER, SIGNAL.minutes],
  'a-share.mood': [CLOSES.index, SIGNAL.minutes],
  'a-share.linkage': [SIGNAL.futures, SIGNAL.minutes],
  'a-share.money': [SIGNAL.repo, SIGNAL.fx, SIGNAL.reverseRepo, SIGNAL.minutes],
  'a-share.bonds': [SIGNAL.futures, CLOSES.index, SIGNAL.minutes],
  'a-share.valuation': [SCENE_INDEX_VALUATION],
  'a-share.capital': [SCENE_MARKET_CAPITAL_FLOW],
  'a-share.margin': [SCENE_MARGIN],
  'a-share.lockup': [SCENE_LOCKUP],
  'a-share.sector-heat': [SCENE_SECTOR_FLOW],
  'a-share.hotspots': [SCENE_MARKET_HOTSPOTS],
  'a-share.hot-sectors': [SCENE_MARKET_HOT_SECTORS],
  'a-share.limit-up': [SCENE_LIMIT_UP],
  'a-share.billboard': [SCENE_LHB],
  'a-share.movers': [SCENE_A_SHARE_MOVERS],
  'hk.quotes': [SCENE_HK_QUOTES],
  'hk.gainers': [SCENE_HK_MOVERS],
  'hk.losers': [SCENE_HK_MOVERS],
  'hk.hsi': [SCENE_INDEX_VALUATION],
  'hk.hstech': [SCENE_INDEX_VALUATION],
  'us.quotes': [SCENE_US_QUOTES],
  'us.gainers': [SCENE_US_MOVERS],
  'us.losers': [SCENE_US_MOVERS],
  'us.spx': [SCENE_INDEX_VALUATION],
  'us.ixic': [SCENE_INDEX_VALUATION],
  'etf.flow': [FLOW_SCENE, SCENE_ETF_RANKING],
  'etf.amount': [SCENE_ETF_RANKING, CLOSES.etf],
  'etf.gainers': [SCENE_ETF_RANKING],
  'etf.losers': [SCENE_ETF_RANKING],
  'etf.profiles': [SCENE_FUND_PROFILE, SCENE_FUND_NET_VALUE],
  'convertible.amount': [SCENE_CONVERTIBLE_RANKING],
  'convertible.gainers': [SCENE_CONVERTIBLE_RANKING],
  'convertible.losers': [SCENE_CONVERTIBLE_RANKING],
  'prediction.polymarket': [predictionScene('polymarket'), TAKER_FLOW_SCENE.id],
  'prediction.kalshi': [predictionScene('kalshi')],
  'prediction.fortytwo': [predictionScene('fortytwo')],
  'crypto.stats': [SCENE_CRYPTO_GLOBAL],
  'crypto.market-cap': [SCENE_CRYPTO_TOP],
  'crypto.volume': [SCENE_CRYPTO_TOP],
  'crypto.gainers': [SCENE_CRYPTO_TOP],
  'crypto.losers': [SCENE_CRYPTO_TOP],
  'crypto.liquidation-rank': [SCENE_CRYPTO_LIQUIDATION_RANK],
  'crypto.exchange-rank': [SCENE_CRYPTO_EXCHANGE_RANK],
  'crypto.perp-pairs': [SCENE_CRYPTO_PERP_PAIRS],
  'crypto.long-short': [SCENE_CRYPTO_LONG_SHORT],
  'crypto.etf-flows': [SCENE_CRYPTO_ETF_FLOWS],
  'crypto.max-pain': [SCENE_CRYPTO_MAX_PAIN],
  'crypto.exchange-balance': [SCENE_CRYPTO_EXCHANGE_BALANCE],
  'crypto.basis': [SCENE_CRYPTO_BASIS],
} as const;

export type CardId = keyof typeof CARD_SCENES;
