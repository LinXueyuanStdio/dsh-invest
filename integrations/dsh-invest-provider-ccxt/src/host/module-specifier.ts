import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * 动态 import 的 ccxt 说明符。E2E 把它指到本地 mock 文件；Windows 上的绝对路径
 * 不是合法的 ESM 说明符，要转成 file URL。
 */
export function ccxtModuleSpecifier(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const specifier = env.DSH_INVEST_CCXT_MODULE ?? 'ccxt';
  return isAbsolute(specifier) ? pathToFileURL(specifier).href : specifier;
}
