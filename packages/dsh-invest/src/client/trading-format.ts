/**
 * 交易页共用的数值格式化与 tone 判定。
 *
 * 为什么固定两位小数:同一个数字会同时出现在列表、详情、Run 页与订单摘要里,
 * 而 `Intl` 的默认写法是「有多少写多少」——`$200.00` 变成 `$200`、`$0.00` 变成
 * `$0`,同一个权益在两张表里长得不一样。设计稿的金额一律两位小数,这里照办。
 *
 * 为什么 tone 按符号判:0 是「没赚没亏」,不是正数。`value > 0` 与 `value < 0`
 * 都不成立时归 flat,NaN 也落在这里 —— 它不能冒充 up。
 *
 * @module dsh-invest/client/trading-format
 */

import type { TradingRun } from '../shared/trading/index.ts';

/** 缺失指标的占位符(设计稿用破折号,不用 0)。 */
const MISSING = '—';

const MONEY_FORMAT = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/*
 * 百分比格式化器按小数位缓存:表格每帧会格式化几十个单元格,而 `Intl.NumberFormat`
 * 的构造比 `format` 贵一个数量级。键只可能是几个小整数,不会长成无界缓存。
 */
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
 * 金额:千分位 + 固定两位小数。
 *
 * `currency` 是**显示符号**而不是 ISO 代码:交易界面只显示一种计价货币
 * (USD / USDT),不做多币种换算与符号本地化,所以这里拼前缀就够了。
 *
 * @param value - 金额;缺失时给 `undefined`。
 * @param currency - 货币符号,默认 `$`。
 * @returns 例如 `$10,248.06`、`-$248.06`、`$0.00`;缺失或非有限数时 `—`。
 */
export function formatMoney(value: number | undefined, currency = '$'): string {
  if (value === undefined || !Number.isFinite(value)) return MISSING;
  // 自己写符号:负号要在货币符号之前(整数金额的 `-$` 是设计稿的写法,
  // 而小数样式的 Intl 不带货币符号),同时把 `-0` 归一成 `$0.00`。
  const sign = value < 0 ? '-' : '';
  return `${sign}${currency}${MONEY_FORMAT.format(Math.abs(value))}`;
}

/**
 * 带符号的金额:正数带 `+`,零与负数沿用 {@link formatMoney}。
 *
 * @param value - 金额。
 * @returns 例如 `+$248.06`、`-$14.20`、`$0.00`;非有限数时 `—`。
 */
export function formatSignedMoney(value: number): string {
  return value > 0 ? `+${formatMoney(value)}` : formatMoney(value);
}

/**
 * 百分比:固定小数位,正数带 `+`,零不带符号。
 *
 * @param value - 百分数(已经乘过 100,`2.48` 表示 2.48%)。
 * @param digits - 小数位,默认 2。
 * @returns 例如 `+2.48%`、`-0.14%`、`0.00%`;缺失或非有限数时 `—`。
 */
export function formatPct(value: number | undefined, digits = 2): string {
  if (value === undefined || !Number.isFinite(value)) return MISSING;
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  // 取绝对值再自己拼符号:负数不会既有 Intl 的负号又有我们拼的负号。
  return `${sign}${pctFormat(digits).format(Math.abs(value))}%`;
}

/** 盈亏配色档。 */
export type PnlTone = 'up' | 'down' | 'flat';

/**
 * 盈亏的配色档。
 *
 * @param value - 盈亏(金额或百分比)。
 * @returns 正数 `up`、负数 `down`、其余(含 0 与 NaN)`flat`。
 */
export function pnlTone(value: number): PnlTone {
  if (value > 0) return 'up';
  if (value < 0) return 'down';
  return 'flat';
}

/** Run 状态的配色档。 */
export type RunTone = 'ok' | 'warn' | 'idle' | 'error';

/**
 * Run 状态与 tone 的对应表。
 *
 * 用穷尽表而不是 `switch` + `default`:新增 Run 状态时 TypeScript 会在这里报错,
 * 而不是让新状态悄悄落到某个默认色上。
 */
const RUN_TONES: Readonly<Record<TradingRun['status'], RunTone>> = {
  created: 'idle',
  running: 'ok',
  paused: 'warn',
  stopped: 'idle',
  interrupted: 'error',
};

/**
 * Run 状态对应的 tone。
 *
 * @param status - Run 状态。
 * @returns `running` = ok,`paused` = warn,`interrupted` = error,其余 = idle。
 */
export function runTone(status: TradingRun['status']): RunTone {
  return RUN_TONES[status];
}
