/**
 * 本插件的词典、命名空间与离线回退；与核心同一套 `{name}` 插值语法。
 */
import type { LocaleFace, LocaleId } from 'dsh-invest/client/service';
import { DICT_EN } from './i18nEn.ts';
import { DICT_ZH, type DictKey } from './i18nZh.ts';

export { DICT_EN, DICT_ZH, type DictKey };

export const NAMESPACE = 'dsh-invest-app-world';
export const DEFAULT_LOCALE: LocaleId = 'en';

export type Translate = (key: string, params?: Record<string, string | number>) => string;

const DICTS: Record<LocaleId, Readonly<Record<string, string>>> = { zh: DICT_ZH, en: DICT_EN };

export function interpolate(template: string, params?: Record<string, string | number>): string {
  if (params === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    (Object.hasOwn(params, name) ? String(params[name]) : match));
}

export function fallbackTranslate(key: string, params?: Record<string, string | number>): string {
  return interpolate(DICTS[DEFAULT_LOCALE][key] ?? key, params);
}

/** 按当前语言取离线词典。 */
export function translatorFor(locale: LocaleId): Translate {
  const dict = DICTS[locale] ?? DICTS[DEFAULT_LOCALE];
  return (key, params) => interpolate(dict[key] ?? key, params);
}

/** 把语言 id 收窄成 zh / en；别的语言用英文。 */
export function localeOf(value: unknown): LocaleId {
  return value === 'zh' ? 'zh' : 'en';
}

/** 绑一个命名空间；缺服务时用离线回退。 */
export function boundTranslate(face: LocaleFace | undefined, namespace = NAMESPACE): Translate {
  if (face === undefined) return (key, params) => fallbackTranslate(key, params);
  const bound = face.bind(namespace);
  return (key, params) => {
    try {
      const translated = bound(key, params);
      return translated === key ? fallbackTranslate(key, params) : translated;
    } catch {
      return fallbackTranslate(key, params);
    }
  };
}

/** 语言面的可观察持有者。 */
export interface LocaleSource {
  subscribe(listener: () => void): () => void;
  getSnapshot(): LocaleFace | undefined;
  set(face: LocaleFace | undefined): void;
}

/** 造一个语言面持有者。 */
export function createLocaleSource(): LocaleSource {
  let face: LocaleFace | undefined;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => face,
    set(next) {
      if (next === face) return;
      face = next;
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch {
          /* 订阅者失败不影响其它界面 */
        }
      }
    },
  };
}

/** 给导航标题这种非组件路径用。 */
export function translateWith(
  source: LocaleSource,
  key: string,
  params?: Record<string, string | number>,
): string {
  return boundTranslate(source.getSnapshot())(key, params);
}

/** 当前语言 id。 */
export function currentLocaleOf(face: LocaleFace | undefined): LocaleId {
  try {
    return localeOf(face?.getSnapshot().active);
  } catch {
    return DEFAULT_LOCALE;
  }
}
