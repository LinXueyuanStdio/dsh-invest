/**
 * 默认自动播放的世界数据场景。每一幕换一个议题、指标和国家，
 * 按 `WORLD_TOUR_INTERVAL_MS` 自动前进；用户操作后交由页面自己接管。
 */
import type { WorldLensId } from '../shared/metrics.ts';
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
