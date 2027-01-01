import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { RotateCw } from 'lucide-react';
import { CardMenuContext, type CardMenuServices } from '../components/card-menu.tsx';
import { useDatasetSources } from '../components/card-sources.tsx';
import { Chip, dataChip, retryActionOf, type ChipSpec } from '../components/modules/shared.tsx';
import { useDetailLocale } from '../detail-tabs/locale.ts';
import type { LocaleSource, Translate } from '../i18n.ts';
import { DetailDatasetContext, type DatasetState } from '../use-dataset.ts';

/** 详情页常驻状态在左，实际来源在右。候选使用正文订阅的参数。 */
export function DetailSources({ states, t, chip, retry }: {
  states: readonly DatasetState<unknown>[];
  t: Translate;
  chip?: ChipSpec | undefined;
  retry?: { label: string; onClick: () => void } | undefined;
}) {
  const sources = useDatasetSources(states, t);
  return <div className="dsh-invest-market-detail-sources" {...sources.events}>
    {chip && <Chip spec={chip} />}
    {retry && <button type="button" className="dsh-invest-market-chip is-action" onClick={retry.onClick}
      title={retry.label} aria-label={retry.label}><RotateCw size={12} aria-hidden="true" /><span>{retry.label}</span></button>}
    {sources.label}
    {sources.menu}
  </div>;
}

const InstrumentStates = createContext<readonly DatasetState<unknown>[]>([]);

/** 报价区和活动页签共用一个菜单，页面切换或卸载时撤销各自的来源。 */
export function InstrumentSources({ children, services, localeSource }: {
  children: ReactNode;
  services: CardMenuServices;
  localeSource: LocaleSource;
}) {
  const { t, locale } = useDetailLocale(localeSource);
  const [states, setStates] = useState<DatasetState<unknown>[]>([]);
  const report = useCallback((state: DatasetState<unknown>) => {
    setStates(previous => [...previous, state]);
    return () => setStates(previous => previous.filter(item => item !== state));
  }, []);
  return <CardMenuContext.Provider value={{ ...services, t, locale }}>
    <DetailDatasetContext.Provider value={report}>
      <InstrumentStates.Provider value={states}>{children}</InstrumentStates.Provider>
    </DetailDatasetContext.Provider>
  </CardMenuContext.Provider>;
}

export function InstrumentSourceActions() {
  const states = useContext(InstrumentStates);
  const context = useContext(CardMenuContext);
  if (!context || !states.length) return null;
  const { t, locale } = context;
  // 同一页里报价和明细各自更新；页头的提示与重试始终指向同一份数据。
  const current = states.find(state => state.status === 'ready' && (state.cached || state.stale))
    ?? states.find(state => state.status === 'error') ?? states[0]!;
  return <DetailSources states={states} t={t} chip={dataChip(t, current, locale)} retry={retryActionOf(t, current)} />;
}
