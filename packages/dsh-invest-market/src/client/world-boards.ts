import { EASTMONEY_WORLD_INDEX, TENCENT_GLOBAL_INDEX } from './instrument-link.ts';
import { GLOBAL } from '../shared/global-scenes.ts';
import { SCENE_HK_QUOTES, SCENE_WORLD_INDICES } from '../shared/board-scenes.ts';
import type { OverseasPayload } from './market-data.ts';
import type { MarketTabProps } from './types.ts';
import { useDataset, type DatasetState } from './use-dataset.ts';

export const WORLD_GROUPS = [
  { id: 'asiaPacific', titleKey: 'region.asiaPacific', ids: ['hsi', 'hscei', 'nikkei', 'shanghai', 'csi300', 'hstech', 'kospi', 'taiex', 'nifty', 'asx', 'sti'] },
  { id: 'europe', titleKey: 'region.europe', ids: ['ftse', 'dax', 'cac', 'stoxx', 'mib', 'ibex', 'smi', 'tasi'] },
  { id: 'americas', titleKey: 'region.americas', ids: ['dji', 'nasdaq', 'sp500', 'ndx', 'rut', 'tsx', 'ibov'] },
] as const;

export function useWorldIndices(props: Pick<MarketTabProps, 'data' | 'nonce'>, enabled = true) {
  const read = { enabled };
  const base = useDataset<OverseasPayload>(props.data, SCENE_WORLD_INDICES, undefined, props.nonce, read);
  const extra = useDataset<OverseasPayload>(props.data, GLOBAL.indices, undefined, props.nonce, read);
  const hk = useDataset<OverseasPayload>(props.data, SCENE_HK_QUOTES, undefined, props.nonce, read);
  return { base, extra, hk };
}

export function mergedBoard(...states: DatasetState<OverseasPayload>[]): DatasetState<OverseasPayload> {
  const ready = states.filter(s => s.status === 'ready');
  const first = ready[0];
  if (!first) return states.find(s => s.status === 'loading') ?? states.find(s => s.status === 'error') ?? states[0]!;
  return {
    status: 'ready', asOf: Math.max(...ready.map(s => s.asOf)),
    cached: ready.some(s => s.cached), stale: states.some(s => s.status === 'error' || s.status === 'ready' && s.stale),
    retry: () => states.forEach(s => s.retry()),
    value: { quotes: ready.flatMap(s => s.value.quotes), unavailable: ready.flatMap(s => s.value.unavailable) },
  };
}

export function worldBoard({ base, extra, hk }: ReturnType<typeof useWorldIndices>) {
  return mergedBoard(base, extra, hk.status === 'ready'
    ? { ...hk, value: { ...hk.value, quotes: hk.value.quotes.filter(q => q.id === 'hstech') } } : hk);
}

export function hasIndexDetail(id: string) {
  return TENCENT_GLOBAL_INDEX[id] !== undefined || EASTMONEY_WORLD_INDEX[id] !== undefined;
}
