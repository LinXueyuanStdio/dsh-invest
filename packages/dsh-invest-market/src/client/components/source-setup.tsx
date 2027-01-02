import { useContext } from 'react';
import { SceneSourceSetup } from 'dsh-invest/client';
import type { Translate } from '../i18n.ts';
import type { DatasetState } from '../use-dataset.ts';
import { FrameSources } from './card-sources.tsx';
import { CardMenuContext, cardSources } from './card-menu.tsx';

export function SourceSetup({ states, t, label }: {
  states: readonly DatasetState<unknown>[];
  t: Translate;
  /** 有独立名称的行或行情格保留名称，用紧凑的配置入口代替空报价。 */
  label?: string;
}) {
  const context = useContext(CardMenuContext);
  return <>
    <FrameSources states={states} t={t} />
    <SceneSourceSetup context={cardSources(context, t)} label={label}
      className="dsh-invest-market-source-setup" srClassName="dsh-invest-market-sr-only"
      requests={states.flatMap(state => state.status === 'unconfigured' ? state.requests ?? [] : [])} />
  </>;
}
