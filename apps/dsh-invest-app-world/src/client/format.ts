/**
 * 世界页的数值格式。
 *
 * 单位来自策展指标；没有单位的自定义指标就只显示数字。世界银行取的是百分比数值
 * （18.2 就是 18.2%），不是 0.182 的比例。
 */
import type { MetricUnit } from '../shared/metrics.ts';
import type { LocaleId } from 'dsh-invest/client/service';

function tagOf(locale: LocaleId): string {
  return locale === 'zh' ? 'zh-CN' : 'en-US';
}

function number(value: number, locale: LocaleId, digits: number): string {
  return new Intl.NumberFormat(tagOf(locale), {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(value);
}

function compact(value: number, locale: LocaleId): string {
  return new Intl.NumberFormat(tagOf(locale), {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

function currency(value: number, locale: LocaleId, compactMode: boolean): string {
  return new Intl.NumberFormat(tagOf(locale), {
    style: 'currency',
    currency: 'USD',
    ...(compactMode
      ? { notation: 'compact' as const, maximumFractionDigits: 1 }
      : { maximumFractionDigits: value < 100 ? 2 : 0 }),
  }).format(value);
}

/**
 * 一个指标值，带世界银行口径的单位。
 * @param value - 原始数值。
 * @param unit - 指标单位。
 * @param locale - 当前界面语言。
 * @returns 可显示的字符串。
 */
export function formatMetricValue(value: number, unit: MetricUnit, locale: LocaleId): string {
  if (!Number.isFinite(value)) return '—';
  switch (unit) {
    case 'usdCompact':
      return currency(value, locale, true);
    case 'usdPerCapita':
      return currency(value, locale, false);
    case 'people':
      return locale === 'zh' ? `${compact(value, locale)}人` : compact(value, locale);
    case 'percent':
      return `${number(value, locale, Math.abs(value) > 0 && Math.abs(value) < 0.1 ? 2 : 1)}%`;
    case 'years':
      return locale === 'zh' ? `${number(value, locale, 1)} 岁` : `${number(value, locale, 1)} yrs`;
    case 'decimal':
      return number(value, locale, 2);
    case 'per1000':
      return locale === 'zh' ? `${number(value, locale, 1)} / 千人` : `${number(value, locale, 1)} per 1,000`;
    case 'per100k':
      return locale === 'zh' ? `${number(value, locale, 1)} / 10 万人` : `${number(value, locale, 1)} per 100,000`;
    case 'perMillion':
      return locale === 'zh' ? `${number(value, locale, 1)} / 百万人` : `${number(value, locale, 1)} per million`;
    case 'index':
      return number(value, locale, 1);
    case 'co2PerCapita':
      return locale === 'zh'
        ? `${number(value, locale, 2)} 吨/人`
        : `${number(value, locale, 2)} t per person`;
    case 'micrograms':
      return `${number(value, locale, 1)} µg/m³`;
    case 'kgOil':
      return locale === 'zh'
        ? `${compact(value, locale)} 千克油当量/人`
        : `${compact(value, locale)} kg oil eq. per person`;
    case 'cubicMeters':
      return locale === 'zh' ? `${compact(value, locale)} m³/人` : `${compact(value, locale)} m³ per person`;
    case 'count':
      return compact(value, locale);
    default:
      return number(value, locale, 1);
  }
}

/**
 * 带正负号的变化；用于「较上期」。
 * @param value - 变化量（与指标同单位）。
 * @param unit - 指标单位。
 * @param locale - 当前界面语言。
 * @returns 带 U+2212 / + 的字符串。
 */
export function formatSignedValue(value: number, unit: MetricUnit, locale: LocaleId): string {
  if (!Number.isFinite(value)) return '—';
  if (Object.is(value, -0) || value === 0) return formatMetricValue(0, unit, locale);
  const sign = value > 0 ? '+' : '−';
  return `${sign}${formatMetricValue(Math.abs(value), unit, locale)}`;
}

/** 变化百分比（`changePct`）的显示。 */
export function formatSignedPercent(value: number, locale: LocaleId): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0%';
  const sign = value > 0 ? '+' : '−';
  const magnitude = Math.abs(value);
  if (magnitude < 0.01) {
    const precise = new Intl.NumberFormat(tagOf(locale), { maximumSignificantDigits: 2 });
    return `${sign}${precise.format(magnitude)}%`;
  }
  return `${sign}${number(magnitude, locale, magnitude < 0.1 ? 2 : 1)}%`;
}

/** 变化方向：正为 `up`，负为 `down`，零/缺测为 `flat`。 */
export function directionOf(value: number | null | undefined): 'up' | 'down' | 'flat' {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) return 'flat';
  return value > 0 ? 'up' : 'down';
}

/** 把 ISO 日期拆成年份；无法识别时原样返回。 */
export function yearLabel(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const match = /^(\d{4})/.exec(value);
  return match?.[1] ?? value;
}
