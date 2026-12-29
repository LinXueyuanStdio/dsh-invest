/**
 * A 股现金市场的通用规则：代码段、ETF 交收与申报数量。
 *
 * 交易所协议不在这里；这里只放「沪深京共有的市场规则」，供 provider 在自己
 * 的标的归一化之后调用。
 *
 * @module dsh-invest-executor-paper/ashare
 */

import { fundIsT0 } from 'dsh-invest/identity';

/** 取 6 位 A 股代码；容忍 `sh600519` / `600519.SH` / `600519`。 */
export function ashareCodeOf(raw: string): string | undefined {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6) return undefined;
  const code = digits.slice(-6);
  return /^\d{6}$/.test(code) ? code : undefined;
}

/** 科创板：688/689 开头。 */
export function isStarMarket(raw: string): boolean {
  const code = ashareCodeOf(raw);
  return code !== undefined && /^68[89]\d{3}$/.test(code);
}

/** 创业板：300/301 开头。 */
export function isChiNext(raw: string): boolean {
  const code = ashareCodeOf(raw);
  return code !== undefined && /^(?:300|301)\d{3}$/.test(code);
}

/**
 * 沪深京申报数量：科创板 200 股起、1 股递增；北交所 100 股起、1 股递增。
 *
 * 主板/创业板仍是 100 股整手，返回 undefined 让执行器用默认值。
 */
export function ashareQuantityRuleOf(raw: string): { readonly minQty: number; readonly stepSize: number } | undefined {
  const code = ashareCodeOf(raw);
  if (code === undefined) return undefined;
  if (/^68[89]\d{3}$/.test(code)) return { minQty: 200, stepSize: 1 };
  if (/^(?:4|83|87|92)/.test(code)) return { minQty: 100, stepSize: 1 };
  return undefined;
}

/** 先按执行器允许的源侧写法取代码，再应用自选与模拟盘共用的交收规则。 */
export function ashareEtfIsT0(raw: string, name: string | undefined): boolean {
  const code = ashareCodeOf(raw);
  return code !== undefined && fundIsT0(code, name);
}

export { ashareExchangeOf } from 'dsh-invest/identity';
