import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';
import { DICT_ZH, type Translate } from '../i18n.ts';
import { frameSources, type DatasetState } from '../use-dataset.ts';

type Source = { id: string; name: string };
type Report = (source: Source) => () => void;
export const CardSources = createContext<Report | null>(null);

export function sourceName(id: string, t: Translate): string {
  const provider = id.split(':')[0]!;
  if (provider === 'market') return t('source.aggregate');
  const key = 'source.' + provider;
  return Object.hasOwn(DICT_ZH, key) ? t(key) : provider;
}

// 每个挂载中的数据块独立登记。同源比较图卸载一条线时，另一条仍保留来源。
export function useSourceHeader(shareParent = false) {
  const parent = useContext(CardSources);
  const [frames, setFrames] = useState<Source[]>([]);
  const report = useCallback((source: Source) => {
    setFrames(previous => [...previous, source]);
    return () => setFrames(previous => previous.filter(item => item !== source));
  }, []);
  const ids = [...new Set(frames.map(frame => frame.id))];
  const names = [...new Set(frames.map(frame => frame.name))];
  return {
    report: shareParent && parent ? parent : report,
    label: names.length > 0 && (
      <small className="dsh-invest-market-signal-source" data-source={ids.join(' ')} title={ids.join(' · ')}>
        {names.join(' · ')}
      </small>
    ),
  };
}

function FrameSource({ id, t }: { id: string; t: Translate }) {
  const report = useContext(CardSources);
  const name = sourceName(id, t);
  useLayoutEffect(() => report?.({ id, name }), [report, id, name]);
  return null;
}

/** 只标注实际渲染的数据帧，切换分组时随内容一起撤销。 */
export function FrameSources({ states, t }: { states: readonly DatasetState<unknown>[]; t: Translate }) {
  return <>{frameSources(states).map(id => <FrameSource key={id} id={id} t={t} />)}</>;
}
