/**
 * 执行会话界面上的标的标识：名称、代码与两行排版。
 *
 * 规则由各个 executor 自己的 UI 注册提供；这里只有每个执行器都能复用的
 * 「名称 + 代码」与「问题 + outcome」两个具体实现，以及没有实现时的兜底。
 *
 * @module dsh-invest-executor-ticket/symbol-identity
 */
import type { ExecutorView } from 'dsh-invest-executor-api';

/** 名称（主标题）+ 可选的代码/outcome（副行）。 */
export interface SymbolIdentity {
  readonly name: string;
  readonly code?: string;
  readonly title: string;
}

/** 当前标的与执行器；`name` 是目录给出的展示名。 */
export interface SymbolIdentityInput {
  readonly ticker: string;
  readonly name?: string;
  readonly executor?: ExecutorView;
}

/** 一个 executor 对旗下标的的标识实现。 */
export type SymbolIdentityOf = (input: SymbolIdentityInput) => SymbolIdentity;

/**
 * 名称做名称、ticker 做代码；两者相同时只显示一次。
 * @param input - 当前标的。
 * @returns 标的标识。
 */
export function nameAndCodeIdentity(input: SymbolIdentityInput): SymbolIdentity {
  const ticker = input.ticker.trim();
  const name = input.name?.trim() ?? '';
  if (name === '' || name === ticker) return { name: ticker, title: ticker };
  return { name, code: ticker, title: `${name} (${ticker})` };
}

/** 「问题 · outcome」按最后一个分隔符拆开。 */
function predictionParts(name: string): { readonly question: string; readonly outcome: string } | undefined {
  const at = name.lastIndexOf(' \u00b7 ');
  if (at <= 0) return undefined;
  const question = name.slice(0, at).trim();
  const outcome = name.slice(at + 3).trim();
  return question === '' || outcome === '' ? undefined : { question, outcome };
}

/**
 * 预测市场用问题做名称、outcome 做副行，不露代币地址。
 * @param input - 当前标的。
 * @returns 标的标识。
 */
export function predictionIdentity(input: SymbolIdentityInput): SymbolIdentity {
  const ticker = input.ticker.trim();
  const name = input.name?.trim() ?? '';
  const parts = name === '' ? undefined : predictionParts(name);
  if (parts !== undefined) return { name: parts.question, code: parts.outcome, title: name };
  if (name !== '' && name !== ticker) return { name, title: name };
  return { name: ticker, title: ticker };
}

/**
 * 用 executor 注册的标识实现；没有注册时退回「名称 + 代码」。
 * @param identity - executor 提供的实现。
 * @param input - 当前标的。
 * @returns 标的标识。
 */
export function resolveSymbolIdentity(identity: SymbolIdentityOf | undefined, input: SymbolIdentityInput): SymbolIdentity {
  return (identity ?? nameAndCodeIdentity)(input);
}

/**
 * 选项与 title 上的一行完整标识。
 * @param identity - 标的标识。
 * @returns `名称 (代码)`；只有一段时只写一段。
 */
export function symbolIdentityOptionLabel(identity: SymbolIdentity): string {
  return identity.code === undefined ? identity.name : `${identity.name} (${identity.code})`;
}
