/** Key 解析：工作区凭据优先，其次启动环境。 */

import { CREDENTIAL_ENV } from '../shared/descriptor.ts';

export interface PolygonAuth {
  resolve(supplied: Readonly<Record<string, string>> | undefined): Promise<string | undefined>;
}

/** 凭据缝里本包用到的最小面。 */
export interface CredentialSeamLike {
  resolve(ref: string, workspaceRoot?: string): Promise<{ readonly value?: string } | undefined>;
}

export function createPolygonAuth(options: {
  readonly environment: () => Record<string, string | undefined>;
  readonly store?: () => { get(name: string): string | undefined } | undefined;
  readonly credentials?: () => CredentialSeamLike | undefined;
}): PolygonAuth {
  return {
    async resolve(supplied) {
      const fromQuery = supplied?.[CREDENTIAL_ENV];
      if (typeof fromQuery === 'string' && fromQuery.trim() !== '') return fromQuery.trim();
      const seam = options.credentials?.();
      if (seam !== undefined) {
        try {
          const resolved = await seam.resolve(CREDENTIAL_ENV);
          if (typeof resolved?.value === 'string' && resolved.value.trim() !== '') return resolved.value.trim();
        } catch {
          // 凭据域坏了就退到启动环境：缺 Key 的错误由请求层统一给出。
        }
      }
      const store = options.store?.();
      const stored = store?.get(CREDENTIAL_ENV);
      if (typeof stored === 'string' && stored.trim() !== '') return stored.trim();
      const env = options.environment()[CREDENTIAL_ENV];
      return typeof env === 'string' && env.trim() !== '' ? env.trim() : undefined;
    },
  };
}
