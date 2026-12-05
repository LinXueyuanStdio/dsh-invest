/**
 * 订单卡上的数字格式化。
 *
 * 投影里的数量/价格/手续费是十进制字符串，直接画会把浮点尾巴带进界面
 * （价格出现过 44483.225000000006）。这里只做**展示**：最多 8 位小数、
 * 千分位分组；不改变任何提交值。
 *
 * @module dsh-invest-executor-ui/number-format
 */

/**
 * 把十进制字符串折成可读数字；非数字原样返回。
 * @param value - 投影里的数量/价格/手续费。
 * @param locale - `Intl.NumberFormat` 的 BCP 47 标签。
 * @param maximumFractionDigits - 最多保留的小数位（缺省 8）。
 * @returns 千分位字符串；空值返回空串。
 */
export function formatNumberText(
  value: string | number | undefined,
  locale: string,
  maximumFractionDigits = 8,
): string {
  if (value === undefined || value === '') return '';
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return String(value);
  return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(parsed);
}
