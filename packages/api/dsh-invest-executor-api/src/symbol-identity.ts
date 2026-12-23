/**
 * 交易界面的标的标识：把名称和代码按品种放在一起。
 *
 * 名称来自目录（`/catalog/symbol` 的 name / description）；股票用公司名，
 * 加密现货通常是交易对本身，永续带 `Perpetual`，预测市场是「问题 · outcome」。
 * 图表左上角的 symbol info 走同一份目录名，这里只把它铺成主标题与副行。
 *
 * @module dsh-invest-executor-api/symbol-identity
 */

/** 标的身份里参与展示的字段。 */
export interface SymbolIdentityInstrument {
  readonly venue: string;
  readonly ticker: string;
  readonly market?: string;
  readonly name?: string;
}

/** 当前执行器的品种信息；用来区分预测市场等需要特殊拆名的品种。 */
export interface SymbolIdentityInput {
  readonly instrument?: SymbolIdentityInstrument;
  /** 执行器的 kind（stock / etf / spot / perp / prediction …）。 */
  readonly kind?: string;
  readonly marketType?: string;
}

/** 名称（主标题）+ 可选的代码/outcome（副行）。 */
export interface SymbolIdentity {
  readonly name: string;
  readonly code?: string;
  readonly title: string;
}

/** 把「问题 · outcome」按最后一个分隔符拆开；没有分隔符时 undefined。 */
function predictionParts(name: string): { readonly question: string; readonly outcome: string } | undefined {
  const at = name.lastIndexOf(' \u00b7 ');
  if (at <= 0) return undefined;
  const question = name.slice(0, at).trim();
  const outcome = name.slice(at + 3).trim();
  return question === '' || outcome === '' ? undefined : { question, outcome };
}

/**
 * 结构化标的 + 目录名 → 界面上的「名称 / 代码」关系。
 * @param input - 标的、目录名与执行器品种。
 * @returns 主标题、可选副行与完整 title。
 */
export function symbolIdentityOf(input: SymbolIdentityInput): SymbolIdentity {
  const ticker = input.instrument?.ticker.trim() ?? '';
  const name = input.instrument?.name?.trim() ?? '';
  const prediction = input.kind === 'prediction'
    || input.marketType === 'prediction'
    || input.instrument?.market === 'prediction';
  if (prediction) {
    const parts = name === '' ? undefined : predictionParts(name);
    if (parts !== undefined) {
      return { name: parts.question, code: parts.outcome, title: name };
    }
    if (name !== '' && name !== ticker) return { name, title: name };
    return { name: ticker, title: ticker };
  }
  if (name === '' || name === ticker) return { name: ticker, title: ticker };
  return { name, code: ticker, title: `${name} (${ticker})` };
}

/**
 * 下单列表选项里的一行文字：`名称 (代码)`；只有一段时只写一段。
 * @param identity - {@link symbolIdentityOf} 的结果。
 * @returns 选项文案。
 */
export function symbolIdentityOptionLabel(identity: SymbolIdentity): string {
  return identity.code === undefined ? identity.name : `${identity.name} (${identity.code})`;
}
