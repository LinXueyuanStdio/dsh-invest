/**
 * 默认自动播放的世界数据场景。每一幕换一个议题、指标和国家，
 * 按 `WORLD_TOUR_INTERVAL_MS` 自动前进；用户操作后交由页面自己接管。
 */
import type { WorldLensId } from '../shared/metrics.ts';
import type { MarketKind } from './markets.ts';
import type { WorldMode } from './prefs.ts';

export interface WorldTourScene {
  readonly id: string;
  readonly lens: WorldLensId;
  readonly indicator: string;
  readonly country: string | null;
  readonly mode: WorldMode;
}

export type WorldTourMode = 'playing' | 'paused' | 'off';

export const WORLD_TOUR_INTERVAL_MS = 8_500;

export const WORLD_TOUR_SCENES: readonly WorldTourScene[] = [
  { id: 'world-gdp', lens: 'growth', indicator: 'NY.GDP.PCAP.CD', country: null, mode: 'level' },
  { id: 'china-growth', lens: 'growth', indicator: 'NY.GDP.MKTP.KD.ZG', country: 'CHN', mode: 'level' },
  { id: 'japan-longevity', lens: 'people', indicator: 'SP.DYN.LE00.IN', country: 'JPN', mode: 'level' },
  { id: 'india-child-health', lens: 'health', indicator: 'SH.DYN.MORT', country: 'IND', mode: 'change' },
  { id: 'brazil-learning', lens: 'learning', indicator: 'SE.SEC.ENRR', country: 'BRA', mode: 'level' },
  { id: 'germany-work', lens: 'work', indicator: 'SL.TLF.CACT.FE.ZS', country: 'DEU', mode: 'level' },
  { id: 'ethiopia-food', lens: 'food', indicator: 'SN.ITK.DEFC.ZS', country: 'ETH', mode: 'level' },
  { id: 'nigeria-electricity', lens: 'energy', indicator: 'EG.ELC.ACCS.ZS', country: 'NGA', mode: 'level' },
  { id: 'indonesia-digital', lens: 'digital', indicator: 'IT.NET.USER.ZS', country: 'IDN', mode: 'level' },
  { id: 'vietnam-cities', lens: 'cities', indicator: 'SP.URB.TOTL.IN.ZS', country: 'VNM', mode: 'level' },
  { id: 'rwanda-parliament', lens: 'society', indicator: 'SG.GEN.PARL.ZS', country: 'RWA', mode: 'level' },
];

export interface MarketStop {
  readonly id: string;
  readonly market: MarketKind;
  readonly quote: string;
  readonly country: string;
}

export type TourStop = WorldTourScene | MarketStop;

export interface TourQueue {
  readonly history: readonly TourStop[];
  readonly current: TourStop;
  readonly upcoming: readonly TourStop[];
  readonly remaining: readonly WorldTourScene[];
  readonly step: number;
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)]!;
}

/** 每轮不放回抽取，跨轮避开刚播放的一幕。下一幕提前确定，预热和播放用同一个结果。 */
function draw(queue: TourQueue, markets: readonly MarketStop[], random: () => number): TourQueue {
  const last = queue.current;
  if (markets.length && (queue.step + 1) % 3 === 0) {
    const recent = queue.history.filter((stop): stop is MarketStop => 'market' in stop).slice(-6);
    const candidates = markets.filter(stop => stop.country !== last.country);
    const fresh = candidates.filter(stop => !recent.some(prev => prev.id === stop.id));
    const different = fresh.filter(stop => stop.market !== recent.at(-1)?.market);
    const choices = different.length ? different : fresh.length ? fresh : candidates;
    if (choices.length) return { ...queue, upcoming: [pick(choices, random)] };
  }
  const pool = queue.remaining.length ? queue.remaining : WORLD_TOUR_SCENES;
  const choices = pool.filter(scene => scene.id !== last.id && scene.country !== last.country);
  const next = pick(choices.length ? choices : pool, random);
  return {
    ...queue, upcoming: [next],
    remaining: pool.filter(scene => scene.id !== next.id),
  };
}

export function startTour(random = Math.random): TourQueue {
  return draw({
    current: WORLD_TOUR_SCENES[0]!, history: [], upcoming: [],
    remaining: WORLD_TOUR_SCENES.slice(1), step: 0,
  }, [], random);
}

export function moveTour(queue: TourQueue, delta: -1 | 1, markets: readonly MarketStop[], random = Math.random): TourQueue {
  if (delta < 0) {
    const previous = queue.history.at(-1);
    if (!previous) return queue;
    return {
      ...queue, step: queue.step - 1, current: previous,
      history: queue.history.slice(0, -1), upcoming: [queue.current, ...queue.upcoming],
    };
  }
  // 行情可能在准备和播放之间断流。只重抽未播放的下一幕，不改写回看的历史。
  const next = queue.upcoming[0]!;
  const prepared = queue.upcoming.length === 1 && 'market' in next && !markets.some(stop => stop.id === next.id)
    ? draw(queue, markets, random) : queue;
  const forward: TourQueue = {
    ...prepared, step: queue.step + 1, current: prepared.upcoming[0]!,
    history: [...queue.history.slice(-49), queue.current], upcoming: queue.upcoming.slice(1),
  };
  return forward.upcoming.length ? forward : draw(forward, markets, random);
}
