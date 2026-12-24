/**
 * 国家名称、收入组 / 区域的中文显示与搜索匹配。
 */
import type { LocaleId } from 'dsh-invest/client/service';
import type { CountryInfo, NaturalEarthCountry, NamedRef } from '../shared/contracts.ts';
import type { Translate } from './i18n.ts';

/** 世界银行收入组的常用排序（高 → 低）。 */
export const INCOME_GROUPS = ['HIC', 'UMC', 'LMC', 'LIC', 'NA'] as const;

/** 中文优先取 Natural Earth 的 NAME_ZH；没有就退回世界银行的英文名。 */
export function countryNameOf(
  info: CountryInfo | undefined,
  shape: NaturalEarthCountry | undefined,
  locale: LocaleId,
): string {
  if (locale === 'zh' && shape !== undefined && shape.nameZh !== null && shape.nameZh !== '') return shape.nameZh;
  return info?.name ?? shape?.name ?? '—';
}

/** 名称 / 代码 / ISO2 / 首都都可搜索。 */
export function countryMatches(info: CountryInfo, shape: NaturalEarthCountry | undefined, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  const haystack = [
    info.id,
    info.iso2,
    info.name,
    info.capitalCity ?? '',
    shape?.nameZh ?? '',
    shape?.name ?? '',
  ].join(' ').toLowerCase();
  return haystack.includes(needle);
}

/** 把输入（ISO3 / ISO2 / 中英文名）解析成 ISO3；找不到返回 undefined。 */
export function resolveCountryInput(
  value: string | undefined,
  countries: readonly CountryInfo[],
  shapes: ReadonlyMap<string, NaturalEarthCountry>,
): string | undefined {
  if (value === undefined) return undefined;
  const needle = value.trim().toLowerCase();
  if (needle === '') return undefined;
  const match = countries.find((info) => {
    const shape = shapes.get(info.id);
    return info.id.toLowerCase() === needle
      || info.iso2.toLowerCase() === needle
      || info.name.toLowerCase() === needle
      || (shape?.nameZh?.toLowerCase() === needle);
  });
  if (match !== undefined) return match.id;
  if (/^[A-Za-z]{3}$/.test(value.trim())) return value.trim().toUpperCase();
  return undefined;
}

/** 收入组 / 区域 / 借贷分类的本地化；缺字典时退回数据源原文。 */
export function localizedRef(
  kind: 'income' | 'region' | 'lending',
  ref: NamedRef | null,
  locale: LocaleId,
  t: Translate,
): string {
  if (ref === null) return '—';
  if (locale !== 'zh') return ref.name;
  const key = `${kind}.${ref.id}`;
  const translated = t(key);
  return translated === key ? ref.name : translated;
}

/** 收入组计数需要的 id；缺失的归 NA。 */
export function incomeGroupOf(info: CountryInfo): string {
  const id = info.incomeLevel?.id;
  return id === 'HIC' || id === 'UMC' || id === 'LMC' || id === 'LIC' ? id : 'NA';
}

/** 供地图旋转使用的经纬度：Natural Earth 标注点优先，退回首都经纬度。 */
export function focusPointOf(
  info: CountryInfo | undefined,
  shape: NaturalEarthCountry | undefined,
): { readonly lon: number; readonly lat: number } | undefined {
  if (shape?.label !== null && shape?.label !== undefined) {
    return { lon: shape.label[0], lat: shape.label[1] };
  }
  if (info !== undefined && info.longitude !== null && info.latitude !== null) {
    return { lon: info.longitude, lat: info.latitude };
  }
  return undefined;
}
