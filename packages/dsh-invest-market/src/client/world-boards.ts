import { GLOBAL } from '../shared/global-scenes.ts';
import { SCENE_HK_QUOTES, SCENE_WORLD_INDICES } from '../shared/board-scenes.ts';
import type { OverseasPayload } from './market-data.ts';
import type { MarketTabProps } from './types.ts';
import { frameSources, useDataset, type DatasetState } from './use-dataset.ts';

export const WORLD_GROUPS = [
  { id: 'asiaPacific', titleKey: 'region.asiaPacific', ids: ['hsi', 'hscei', 'nikkei', 'shanghai', 'csi300', 'hstech', 'kospi', 'taiex', 'nifty', 'asx', 'sti'] },
  { id: 'europe', titleKey: 'region.europe', ids: ['ftse', 'dax', 'cac', 'stoxx', 'mib', 'ibex', 'smi', 'tasi'] },
  { id: 'americas', titleKey: 'region.americas', ids: ['dji', 'nasdaq', 'sp500', 'ndx', 'rut', 'tsx', 'ibov'] },
] as const;

export function useWorldIndices(props: Pick<MarketTabProps, 'data' | 'nonce'>, options: boolean | { enabled: boolean; visible: boolean } = true,
  hkOptions?: { enabled: boolean; visible: boolean }) {
  const read = typeof options === 'boolean' ? { enabled: options } : options;
  const base = useDataset<OverseasPayload>(props.data, SCENE_WORLD_INDICES, undefined, props.nonce, read);
  const extra = useDataset<OverseasPayload>(props.data, GLOBAL.indices, undefined, props.nonce, read);
  const hk = useDataset<OverseasPayload>(props.data, SCENE_HK_QUOTES, undefined, props.nonce, hkOptions ?? read);
  const regional = useDataset<OverseasPayload>(props.data, GLOBAL.regional, undefined, props.nonce, read);
  return { base, extra, hk, regional };
}

export function mergedBoard(...states: DatasetState<OverseasPayload>[]): DatasetState<OverseasPayload> {
  const ready = states.filter(s => s.status === 'ready');
  const first = ready[0];
  const requests = states.flatMap(state => state.requests ?? []);
  if (!first) return { ...(states.find(s => s.status === 'loading') ?? states.find(s => s.status === 'unconfigured')
    ?? states.find(s => s.status === 'error') ?? states[0]!), requests };
  const quotes = new Map(ready.flatMap(s => s.value.quotes.map(q => [q.id, q] as const)));
  const missing = new Set(ready.flatMap(s => s.value.unavailable ?? []));
  return {
    requests, sources: frameSources(ready),
    status: 'ready', asOf: Math.max(...ready.map(s => s.asOf)),
    cached: ready.some(s => s.cached), stale: states.some(s => s.status === 'error' || s.status === 'ready' && s.stale),
    retry: () => states.forEach(s => s.retry()),
    value: { quotes: [...quotes.values()], unavailable: [...missing].filter(id => !quotes.has(id)) },
  };
}

export function worldBoard({ base, extra, hk, regional }: ReturnType<typeof useWorldIndices>) {
  return mergedBoard(base, extra, regional, hk.status === 'ready'
    ? { ...hk, value: { ...hk.value, quotes: hk.value.quotes.filter(q => q.id === 'hstech') } } : hk);
}
