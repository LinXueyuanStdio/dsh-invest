import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';
import { CardMenuContext, sourceName, useCardMenu, type Frame } from './card-menu.tsx';
import type { Translate } from '../i18n.ts';
import { frameSources, type DatasetState } from '../use-dataset.ts';

type ReportedFrame = Frame & {
  pending?: 'cached' | 'stale' | undefined;
  retry?: (() => void) | undefined;
};
type Report = (source: ReportedFrame) => () => void;
export const CardSources = createContext<Report | null>(null);

// 每个挂载中的数据块独立登记。同源比较图卸载一条线时，另一条仍保留来源。
export function useSourceHeader(shareParent = false) {
  const parent = useContext(CardSources);
  const [frames, setFrames] = useState<ReportedFrame[]>([]);
  const report = useCallback((source: ReportedFrame) => {
    setFrames(previous => [...previous, source]);
    return () => setFrames(previous => previous.filter(item => item !== source));
  }, []);
  const shared = !!(shareParent && parent);
  const actions = useSourceActions(frames, shared);
  const context = useContext(CardMenuContext);
  const pending = frames.find(frame => frame.pending)?.pending;
  const retries = new Set(frames.flatMap(frame => frame.retry ? [frame.retry] : []));
  // 嵌套分组在正文里取数，旧帧也只在标题栏显示，避免每组多出一行。
  const status = pending && context ? {
    chip: { tone: pending, label: context.t(pending === 'cached' ? 'state.cached' : 'state.staleChip') },
    retry: { label: context.t('state.retry'), onClick: () => retries.forEach(retry => retry()) },
  } : undefined;
  return { ...actions, report: shared ? parent : report, status };
}

function useSourceActions(frames: Frame[], shared: boolean, fallback?: string) {
  const actions = useCardMenu(frames, shared);
  const ids = [...new Set(frames.map(frame => frame.id).filter(Boolean))];
  const names = [...new Set(frames.map(frame => frame.name).filter(Boolean))];
  const label = names.join(' · ') || actions.prompt || (actions.onClick && fallback);
  const attrs = {
    className: 'dsh-invest-market-signal-source',
    'data-source': ids.length ? ids.join(' ') : undefined,
    title: ids.join(' · ') || undefined,
  };
  return {
    ...actions,
    label: label && (actions.onClick
      ? <button type="button" {...attrs} aria-haspopup="menu" aria-expanded={actions.expanded}
          onClick={actions.onClick}>{label}</button>
      : <small {...attrs}>{label}</small>),
  };
}

function framesOf(states: readonly DatasetState<unknown>[], t: Translate): ReportedFrame[] {
  const frames = states.flatMap(state => (state.requests ?? []).map(({ source, scene, key }) => ({
    scene, paramsKey: key, id: source ?? '', name: source ? sourceName(source, t) : '',
    unconfigured: state.status === 'unconfigured',
    ...(state.status === 'ready' && (state.cached || state.stale) ? {
      pending: state.cached ? 'cached' as const : 'stale' as const, retry: state.retry,
    } : {}),
  })));
  const other = frameSources(states).filter(id => !frames.some(frame => frame.id === id));
  return [...frames, ...other.map(id => ({ id, name: sourceName(id, t) }))];
}

/** 详情页和独立榜单持有自己的全部订阅，可直接读取当前帧。 */
export function useDatasetSources(states: readonly DatasetState<unknown>[], t: Translate) {
  return useSourceActions(framesOf(states, t), false, t('source.select'));
}

function FrameSource({ id, name, scene, paramsKey, unconfigured, pending, retry }: ReportedFrame) {
  const report = useContext(CardSources);
  useLayoutEffect(() => report?.({ id, name, scene, paramsKey, unconfigured, pending, retry }),
    [report, id, name, scene, paramsKey, unconfigured, pending, retry]);
  return null;
}

/** 只标注实际渲染的数据帧，切换分组时随内容一起撤销。 */
export function FrameSources({ states, t }: { states: readonly DatasetState<unknown>[]; t: Translate }) {
  return <>{framesOf(states, t).map((frame, index) => <FrameSource key={index} {...frame} />)}</>;
}
