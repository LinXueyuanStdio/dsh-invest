/** 双 header 鉴权：`APCA-API-KEY-ID` + `APCA-API-SECRET-KEY`。 */

import { KEY_ENV, SECRET_ENV } from '../shared/descriptor.ts';

export interface AlpacaAuth {
  headers(supplied: Readonly<Record<string, string>> | undefined): Readonly<Record<string, string>> | undefined;
}

export function createAlpacaAuth(options: {
  readonly environment: () => Record<string, string | undefined>;
}): AlpacaAuth {
  const read = (supplied: Readonly<Record<string, string>> | undefined, name: string): string | undefined => {
    const fromQuery = supplied?.[name];
    if (typeof fromQuery === 'string' && fromQuery.trim() !== '') return fromQuery.trim();
    const env = options.environment()[name];
    return typeof env === 'string' && env.trim() !== '' ? env.trim() : undefined;
  };
  return {
    headers(supplied) {
      const keyId = read(supplied, KEY_ENV);
      const secret = read(supplied, SECRET_ENV);
      if (keyId === undefined || secret === undefined) return undefined;
      return { 'APCA-API-KEY-ID': keyId, 'APCA-API-SECRET-KEY': secret };
    },
  };
}
