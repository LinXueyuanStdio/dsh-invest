import { useMemo, useSyncExternalStore } from 'react';
import type { InvestDataApi, LocaleId } from 'dsh-invest/client/service';
import type { QuoteColorSource } from 'dsh-invest-ui-primitives/quote-colors';
import type { WorldFocus } from '../shared/contracts.ts';
import {
  boundTranslate,
  currentLocaleOf,
  type LocaleSource,
} from './i18n.ts';
import type { PrefsStorage } from './prefs.ts';
import { WorldPage } from './world-page.tsx';

export interface WorldSurfaceProps {
  readonly data: InvestDataApi;
  readonly colorScheme?: QuoteColorSource;
  readonly localeSource: LocaleSource;
  readonly fallbackLocale?: LocaleId;
  readonly initialFocus?: WorldFocus;
  readonly storage?: PrefsStorage;
  readonly askAi?: (prompt: string) => boolean;
  readonly onCloseStack?: () => void;
}

/** 把宿主的语言面接到世界页；语言服务晚到时页面立即换用新词典。 */
export function WorldSurface({
  data,
  colorScheme,
  localeSource,
  fallbackLocale,
  initialFocus,
  storage,
  askAi,
  onCloseStack,
}: WorldSurfaceProps) {
  const face = useSyncExternalStore(localeSource.subscribe, localeSource.getSnapshot, localeSource.getSnapshot);
  const t = useMemo(() => boundTranslate(face), [face]);
  const locale = face === undefined ? fallbackLocale ?? 'en' : currentLocaleOf(face);
  return (
    <WorldPage
      data={data}
      colorScheme={colorScheme}
      t={t}
      locale={locale}
      {...(initialFocus === undefined ? {} : { initialFocus })}
      {...(storage === undefined ? {} : { storage })}
      {...(askAi === undefined ? {} : { askAi })}
      {...(onCloseStack === undefined ? {} : { onCloseStack })}
    />
  );
}
