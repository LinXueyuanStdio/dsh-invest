/**
 * CoinGlass provider 抛给核心的错误。
 *
 * 核心按 `code` 字符串分类（不认识就按 `upstream-error`），所以这里不做 `instanceof`
 * 的对外承诺。
 *
 * @module dsh-invest-provider-coinglass/host/errors
 */

/** 本包会抛出的数据面错误码。 */
export type CoinglassErrorCode =
  | 'bad-args'
  | 'not-covered'
  | 'rate-limited'
  | 'unconfigured'
  | 'upstream-error';

/** 带数据面错误码的异常。 */
export class CoinglassError extends Error {
  readonly code: CoinglassErrorCode;

  constructor(code: CoinglassErrorCode, message: string) {
    super(message);
    this.name = 'CoinglassError';
    this.code = code;
  }
}
