import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';
import { sourceName, useCardMenu, type Frame } from './card-menu.tsx';
import type { Translate } from '../i18n.ts';
import { frameSources, type DatasetState } from '../use-dataset.ts';

type Report = (source: Frame) => () => void;
export const CardSources = createContext<Report | null>(null);

// 每个挂载中的数据块独立登记。同源比较图卸载一条线时，另一条仍保留来源。
export function useSourceHeader(shareParent = false) {
  const parent = useContext(CardSources);
  const [frames, setFrames] = useState<Frame[]>([]);
  const report = useCallback((source: Frame) => {
    setFrames(previous => [...previous, source]);
    return () => setFrames(previous => previous.filter(item => item !== source));
  }, []);
  const actions = useCardMenu(frames, !!(shareParent && parent));
  const ids = [...new Set(frames.map(frame => frame.id).filter(Boolean))];
  const names = [...new Set(frames.map(frame => frame.name).filter(Boolean))];
  const label = names.join(' · ') || actions.prompt;
  const attrs = {
    className: 'dsh-invest-market-signal-source',
    'data-source': ids.length ? ids.join(' ') : undefined,
    title: ids.join(' · ') || undefined,
  };
  return {
    ...actions,
    report: shareParent && parent ? parent : report,
    label: label && (actions.onClick
      ? <button type="button" {...attrs} aria-haspopup="menu" aria-expanded={actions.expanded}
          onClick={actions.onClick}>{label}</button>
      : <small {...attrs}>{label}</small>),
  };
}

function FrameSource({ id, t, scene, paramsKey, unconfigured }: Omit<Frame, 'name'> & { t: Translate }) {
  const report = useContext(CardSources);
  const name = id ? sourceName(id, t) : '';
  useLayoutEffect(() => report?.({ id, name, scene, paramsKey, unconfigured }),
    [report, id, name, scene, paramsKey, unconfigured]);
  return null;
}

/** 只标注实际渲染的数据帧，切换分组时随内容一起撤销。 */
export function FrameSources({ states, t }: { states: readonly DatasetState<unknown>[]; t: Translate }) {
  const requests = states.flatMap(state => (state.requests ?? []).map(request => ({
    ...request, unconfigured: state.status === 'unconfigured',
  })));
  const other = frameSources(states).filter(id => !requests.some(request => request.source === id));
  return <>
    {requests.map(({ scene, key, source, unconfigured }, index) => (
      <FrameSource key={index} id={source ?? ''} scene={scene} paramsKey={key} unconfigured={unconfigured} t={t} />
    ))}
    {other.map(id => <FrameSource key={id} id={id} t={t} />)}
  </>;
}
