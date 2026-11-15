/**
 * 资产页的数值格式化。
 *
 * 为什么金额固定两位小数:同一笔权益会出现在汇总卡、组合卡与持仓表里,而 `Intl`
 * 的默认写法是「有多少写多少」——`$200.00` 变成 `$200`、`$0.00` 变成 `$0`。
 * 价格与数量则不能这样:小额币价 `0.00001234` 被两位小数一收就成 `0.00`。
 *
 * @module dsh-invest-asset/client/format
 */

/** 缺失指标的占位符(设计稿用破折号,不用 0)。 */
export const MISSING = '—';

const MONEY_FORMAT = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const PRICE_FORMAT = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 8,
});

const QTY_FORMAT = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 8,
});

/**
 * 金额:千分位 + 固定两位小数。
 *
 * `currency` 是**显示符号**而不是 ISO 代码:组合视图不带账户计价货币,资产页不做
 * 多币种换算,所以这里只拼前缀,不假装知道币种。
 *
 * @param value - 金额;缺失时给 `undefined`。
 * @param currency - 货币符号,默认 `$`。
 * @returns 例如 `$10,248.06`、`-$248.06`、`$0.00`;缺失或非有限数时 `—`。
 */
export function formatMoney(value: number | undefined, currency = '$'): string {
  if (value === undefined || !Number.isFinite(value)) return MISSING;
  const sign = value < 0 ? '-' : '';
  // -0 不是亏损,归一成 $0.00。
  return `${sign}${currency}${MONEY_FORMAT.format(Math.abs(value))}`;
}

/**
 * 带符号的金额:正数带 `+`,零与负数沿用 {@link formatMoney}。
 * @param value - 金额。
 * @returns 例如 `+$248.06`、`-$14.20`、`$0.00`;非有限数时 `—`。
 */
export function formatSignedMoney(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return MISSING;
  return value > 0 ? `+${formatMoney(value)}` : formatMoney(value);
}

/**
 * 价格:至少两位、最多八位小数(小额币价不被四舍五入成 0.00)。
 * @param value - 价格。
 * @returns 例如 `65,000.00`、`0.00001234`;缺失时 `—`。
 */
export function formatPrice(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return MISSING;
  return PRICE_FORMAT.format(value);
}

/**
 * 数量:最多八位小数、去掉尾零。
 * @param value - 数量(空头为负)。
 * @returns 例如 `12`、`1.5`、`-2`;缺失时 `—`。
 */
export function formatQty(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return MISSING;
  return QTY_FORMAT.format(value);
}

const PCT_FORMATS = new Map<number, Intl.NumberFormat>();

function pctFormat(digits: number): Intl.NumberFormat {
  let formatter = PCT_FORMATS.get(digits);
  if (formatter === undefined) {
    formatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    PCT_FORMATS.set(digits, formatter);
  }
  return formatter;
}

/**
 * 百分比:固定小数位,正数带 `+`,零不带符号。
 * @param value - 百分数(已经乘过 100,`2.48` 表示 2.48%)。
 * @param digits - 小数位,默认 2。
 * @returns 例如 `+2.48%`、`-0.14%`、`0.00%`;缺失时 `—`。
 */
export function formatPct(value: number | undefined, digits = 2): string {
  if (value === undefined || !Number.isFinite(value)) return MISSING;
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}${pctFormat(digits).format(Math.abs(value))}%`;
}

/**
 * 权重:组合视图给的是比例(0.62 = 62%),这里乘 100 再交给百分比。
 * @param value - 比例;空头为负。
 * @returns 例如 `+61.90%`、`-26.66%`;缺失时 `—`。
 */
export function formatWeight(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return MISSING;
  return formatPct(value * 100);
}

/**
 * 时钟(时:分:秒)。
 *
 * 不带 locale 时用 UTC 口径;带 locale 时走 `Intl`(仍是绝对时刻,不做时区换算)。
 * @param value - epoch 毫秒。
 * @param locale - 语言标签。
 * @returns 例如 `09:05:07`;0 / 非有限数时 `—`。
 */
export function formatClock(value: number | undefined, locale?: string): string {
  if (value === undefined || !(value > 0) || !Number.isFinite(value)) return MISSING;
  const date = new Date(value);
  if (locale === undefined || locale === '') return date.toISOString().slice(11, 19);
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

/** 盈亏配色档。 */
export type PnlTone = 'up' | 'down' | 'flat';

/**
 * 盈亏的配色档。
 * @param value - 盈亏(金额或百分比)。
 * @returns 正数 `up`、负数 `down`、其余(含 0 与 NaN)`flat`。
 */
export function pnlTone(value: number): PnlTone {
  if (value > 0) return 'up';
  if (value < 0) return 'down';
  return 'flat';
}
