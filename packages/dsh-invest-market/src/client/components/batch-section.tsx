import { useState, type ReactNode } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { Translate } from '../i18n.ts';
import { hiddenByConfiguration, useDataset } from '../use-dataset.ts';
import { SectionBody, SkeletonRows } from './modules/shared.tsx';

interface Props<T> {
  data: InvestDataApi;
  scene: string;
  tickers: string[];
  title: string;
  t: Translate;
  active?: boolean;
  nonce?: number;
  controls: ReactNode;
  children: (value: T) => ReactNode;
}

/** Keep list order in the view. Reordering a live ranking must not cause a new batch read. */
export function BatchSection<T>({ data, scene, tickers, active = true, nonce, title, t, controls, children }: Props<T>) {
  const [open, setOpen] = useState(false);
  const state = useDataset<T>(data, scene, { tickers: [...tickers].sort() }, nonce,
    { enabled: open && active && tickers.length > 0 });
  if (!tickers.length) return null;
  return <div className="dsh-invest-market-period" data-source={state.status === 'ready' ? state.source : undefined}>
    <div className="dsh-invest-market-period-tools">
      <button type="button" className="dsh-invest-market-text-button" aria-expanded={open}
        onClick={() => setOpen(!open)}>{title} <span aria-hidden="true">{open ? '−' : '+'}</span></button>
      {open && <div role="group" aria-label={title} className="dsh-invest-market-segments">{controls}</div>}
    </div>
    {open && state.status === 'ready' && (state.stale || state.cached) &&
      <small role="status">{t(state.stale ? 'state.stale' : 'state.cached')}</small>}
    {open && hiddenByConfiguration(state) && <small role="status">{t('state.unconfiguredHint')}</small>}
    {open && <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={2} />}>{children}</SectionBody>}
  </div>;
}
