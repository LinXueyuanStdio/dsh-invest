/**
 * 旧版工作区凭据的读取:只用于升级迁移,形状不对一律当「没有」。
 * @module tests/host/trading/legacy-credentials
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readLegacyCredentials } from '../../../src/host/trading/legacy-credentials.ts';

let root = '';
let file = '';

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-legacy-credentials-'));
  file = join(root, 'credentials.json');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('readLegacyCredentials', () => {
  it('reads the live fields of an exchange connection', async () => {
    await writeFile(file, JSON.stringify({
      schemaVersion: 1,
      accounts: {
        'exchange:binance-live-abcd1234': {
          live: { apiKey: 'KEY', apiSecret: 'SECRET' },
          testnet: { apiKey: 'TKEY', apiSecret: 'TSECRET' },
        },
      },
    }));
    await expect(readLegacyCredentials(file, 'exchange:binance-live-abcd1234', 'live'))
      .resolves.toEqual({ apiKey: 'KEY', apiSecret: 'SECRET' });
    await expect(readLegacyCredentials(file, 'exchange:binance-live-abcd1234', 'testnet'))
      .resolves.toEqual({ apiKey: 'TKEY', apiSecret: 'TSECRET' });
  });

  it('returns undefined for a missing connection, mode or file', async () => {
    await writeFile(file, JSON.stringify({ accounts: { other: { live: { apiKey: 'K' } } } }));
    await expect(readLegacyCredentials(file, 'exchange:missing', 'live')).resolves.toBeUndefined();
    await expect(readLegacyCredentials(file, 'other', 'testnet')).resolves.toBeUndefined();
    await expect(readLegacyCredentials(join(root, 'nope.json'), 'other', 'live')).resolves.toBeUndefined();
  });

  it('drops non-string and empty fields', async () => {
    await writeFile(file, JSON.stringify({
      accounts: {
        'exchange:x': { live: { apiKey: 'KEY', apiSecret: '  ', nested: { a: 1 }, count: 3 } },
      },
    }));
    await expect(readLegacyCredentials(file, 'exchange:x', 'live')).resolves.toEqual({ apiKey: 'KEY' });
  });

  it('treats malformed JSON and wrong shapes as absent', async () => {
    await writeFile(file, '{ not json');
    await expect(readLegacyCredentials(file, 'exchange:x', 'live')).resolves.toBeUndefined();
    await writeFile(file, JSON.stringify({ accounts: [] }));
    await expect(readLegacyCredentials(file, 'exchange:x', 'live')).resolves.toBeUndefined();
    await writeFile(file, JSON.stringify({ accounts: { 'exchange:x': { live: [] } } }));
    await expect(readLegacyCredentials(file, 'exchange:x', 'live')).resolves.toBeUndefined();
  });
});
