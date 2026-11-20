/**
 * 详情 tab 的语言面（与服务面晚到/切换时重渲染）。
 *
 * @module dsh-invest-market/client/detail-tabs/locale
 */

import { useSyncExternalStore } from 'react';
import {
  boundTranslate,
  DEFAULT_LOCALE,
  NAMESPACE,
  type LocaleSource,
  type Translate,
} from '../i18n.ts';

/** 当前语言 + 翻译函数。 */
export function useDetailLocale(source: LocaleSource): { t: Translate; locale: string } {
  const face = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
  const active = face?.getSnapshot().active ?? DEFAULT_LOCALE;
  return { t: boundTranslate(face, NAMESPACE), locale: active };
}
