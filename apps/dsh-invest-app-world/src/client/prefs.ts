/**
 * 「世界」页的查看偏好：指标、议题、着色模式、时间与选中的国家。
 *
 * 存在 localStorage 里：这些是「这台机器上的我」，不跟工作区走。读不出来的行一律
 * 退回默认值，不让一个坏字段毁掉整页。
 */
import {
  CURATED_METRICS,
  DEFAULT_LENS_ID,
  DEFAULT_METRIC_ID,
  WORLD_LENSES,
  type WorldLensId,
} from '../shared/metrics.ts';
import type { WorldFocus } from '../shared/contracts.ts';

export const WORLD_PREF_KEY = 'dsh-invest-world:v1';

export type WorldMode = 'level' | 'change';

export interface WorldPrefs {
  readonly indicator: string;
  readonly lens: WorldLensId;
  readonly mode: WorldMode;
  /** `null` = 各国最新可用；否则是四位年份。 */
  readonly year: string | null;
  readonly autoRotate: boolean;
  readonly showLabels: boolean;
  readonly selectedCountry: string | null;
  readonly compare: readonly string[];
}

export const DEFAULT_WORLD_PREFS: WorldPrefs = {
  indicator: DEFAULT_METRIC_ID,
  lens: DEFAULT_LENS_ID,
  mode: 'level',
  year: null,
  autoRotate: true,
  showLabels: true,
  selectedCountry: null,
  compare: [],
};

const METRIC_IDS = new Set(CURATED_METRICS.map((one) => one.id));
const LENS_IDS = new Set(WORLD_LENSES.map((one) => one.id));

function textOf(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' || trimmed.length > max ? undefined : trimmed;
}

function countryOf(value: unknown): string | undefined {
  const text = textOf(value, 64);
  return text === undefined ? undefined : text.toUpperCase();
}

/**
 * 把任意值收窄成偏好；坏字段逐项回默认。
 * @param value - localStorage 解析结果或任意值。
 * @returns 完整偏好。
 */
export function normalizeWorldPrefs(value: unknown): WorldPrefs {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return DEFAULT_WORLD_PREFS;
  const record = value as Record<string, unknown>;
  const indicator = textOf(record['indicator'], 64) ?? DEFAULT_METRIC_ID;
  const rawLens = record['lens'];
  const lens = typeof rawLens === 'string' && LENS_IDS.has(rawLens as WorldLensId)
    ? rawLens as WorldLensId
    : (CURATED_METRICS.find((one) => one.id === indicator)?.lens ?? DEFAULT_LENS_ID);
  const mode: WorldMode = record['mode'] === 'change' ? 'change' : 'level';
  const rawYear = record['year'];
  const year = typeof rawYear === 'string' && /^\d{4}$/.test(rawYear) ? rawYear : null;
  const selectedCountry = countryOf(record['selectedCountry']);
  const rawCompare = Array.isArray(record['compare']) ? record['compare'] : [];
  const compare: string[] = [];
  for (const one of rawCompare) {
    const id = countryOf(one);
    if (id === undefined || compare.includes(id)) continue;
    compare.push(id);
    if (compare.length >= 3) break;
  }
  return {
    indicator,
    lens,
    mode,
    year,
    autoRotate: record['autoRotate'] !== false,
    showLabels: record['showLabels'] !== false,
    selectedCountry: selectedCountry ?? null,
    compare,
  };
}

/** localStorage 的最小切面（测试用替身）。 */
export interface PrefsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): PrefsStorage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/**
 * 读偏好；没有存储、没有值或 JSON 坏了都回默认。
 * @param storage - 缺省 localStorage。
 */
export function loadWorldPrefs(storage: PrefsStorage | undefined = defaultStorage()): WorldPrefs {
  if (storage === undefined) return DEFAULT_WORLD_PREFS;
  try {
    const raw = storage.getItem(WORLD_PREF_KEY);
    if (raw === null) return DEFAULT_WORLD_PREFS;
    return normalizeWorldPrefs(JSON.parse(raw));
  } catch {
    return DEFAULT_WORLD_PREFS;
  }
}

/**
 * 写偏好；失败（隐私模式 / 配额）静默，不影响当前画面。
 * @param prefs - 要写的偏好。
 * @param storage - 缺省 localStorage。
 */
export function saveWorldPrefs(prefs: WorldPrefs, storage: PrefsStorage | undefined = defaultStorage()): void {
  if (storage === undefined) return;
  try {
    storage.setItem(WORLD_PREF_KEY, JSON.stringify({ ...prefs, schemaVersion: 1 }));
  } catch {
    /* 没有持久化也能用 */
  }
}

/** 当前指标所在议题；用户选的自定义指标归入上次的议题。 */
export function lensForIndicator(indicator: string, fallback: WorldLensId): WorldLensId {
  return CURATED_METRICS.find((one) => one.id === indicator)?.lens ?? fallback;
}

/** 指标是否在策展表里（给搜索面板判断）。 */
export function isCuratedMetricId(indicator: string): boolean {
  return METRIC_IDS.has(indicator);
}

/**
 * 把动作 / 页面栈带来的聚焦合并进已存偏好。指标代码按大小写不敏感匹配策展表，
 * 国家可以传 ISO3、ISO2 或名称（页面在拿到元数据后再解析）。
 */
export function applyFocusToPrefs(base: WorldPrefs, focus: WorldFocus | undefined): WorldPrefs {
  if (focus === undefined) return base;
  let next: WorldPrefs = base;
  if (focus.lens !== undefined && LENS_IDS.has(focus.lens as WorldLensId)) {
    next = { ...next, lens: focus.lens as WorldLensId };
  }
  if (focus.indicator !== undefined) {
    const curated = CURATED_METRICS.find((one) =>
      one.id === focus.indicator || one.id.toLowerCase() === focus.indicator!.toLowerCase());
    next = {
      ...next,
      indicator: curated?.id ?? focus.indicator,
      ...(curated === undefined ? {} : { lens: curated.lens }),
    };
  }
  if (focus.mode === 'level' || focus.mode === 'change') next = { ...next, mode: focus.mode };
  if (focus.year !== undefined) next = { ...next, year: focus.year };
  if (focus.country !== undefined) next = { ...next, selectedCountry: focus.country };
  if (focus.compare !== undefined) next = { ...next, compare: [...focus.compare] };
  return normalizeWorldPrefs(next);
}
