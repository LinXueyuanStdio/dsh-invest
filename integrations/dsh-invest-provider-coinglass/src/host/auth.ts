/**
 * CoinGlass 的认证：一次请求解析一次。
 *
 * 顺序固定：宿主凭据接缝（工作区 `.env` > 启动环境 > 官方凭据域）→ 启动环境。
 * Key 只进请求头 `CG-API-KEY`，不进 URL。
 *
 * @module dsh-invest-provider-coinglass/host/auth
 */

import { API_KEY_HEADER, CREDENTIAL_ENV, USER_AGENT } from '../shared/descriptor.ts';

/** 凭据接缝里本包用到的成员（`ctx.invest.credentials` 的结构子集）。 */
export interface CredentialSeamLike {
  resolve(ref: string, workspaceRoot?: string): Promise<{ readonly value?: string } | undefined>;
}

/** 解析 Key 需要的宿主面。 */
export interface CoinglassAuthOptions {
  readonly credentials?: () => CredentialSeamLike | undefined;
  readonly environment?: () => Record<string, string | undefined>;
}

/** 非空字符串（去首尾空白）。 */
function clean(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

/**
 * 读当前生效的 Key。
 * @param options - 宿主面与本次读取所属的工作区。
 * @returns Key；没有时 undefined。
 */
export async function resolveKey(
  options: CoinglassAuthOptions & { readonly workspaceRoot?: string },
): Promise<string | undefined> {
  const seam = options.credentials?.();
  if (seam !== undefined) {
    try {
      const resolved = await seam.resolve(CREDENTIAL_ENV, options.workspaceRoot);
      const value = clean(resolved?.value);
      if (value !== undefined) return value;
    } catch {
      // 凭据域坏了就退到启动环境：缺 Key 的错误由读取层统一给出。
    }
  }
  const environment = options.environment ?? (() => process.env);
  return clean(environment()[CREDENTIAL_ENV]);
}

/**
 * 请求头。
 * @param key - API Key。
 * @returns `CG-API-KEY` 与两个普通头。
 */
export function requestHeaders(key: string): Readonly<Record<string, string>> {
  return {
    [API_KEY_HEADER]: key,
    accept: 'application/json',
    'user-agent': USER_AGENT,
  };
}
