/**
 * 旧默认订阅的一次性迁移:全市场常驻 → 空(读即订阅)。
 *
 * @module tests/host/lake/legacy-scope
 */

import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ensureLake } from '../../../src/host/lake/init.ts';

/** 2026-11 之前 `DEFAULT_SCOPE` 写进用户目录的那份。 */
const LEGACY = {
  version: 1,
  revision: 1,
  subscriptions: [
    { venue: 'binance', marketType: 'usdm', symbols: '*', kinds: ['trade'], tf: ['5m', '1h'], since: '-90d' },
  ],
};

async function withScope(scope: unknown): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-lake-legacy-'));
  await mkdir(join(root, '_meta'), { recursive: true });
  await writeFile(join(root, '_meta', 'subscriptions.json'), JSON.stringify(scope), 'utf8');
  return root;
}

describe('旧默认订阅的迁移', () => {
  it('正好是旧默认值 → 清空(它从来不是用户写的)', async () => {
    const root = await withScope(LEGACY);
    const { scope } = await ensureLake(root);
    expect(scope.subscriptions).toEqual([]);
    const raw = JSON.parse(await readFile(join(root, '_meta', 'subscriptions.json'), 'utf8')) as { subscriptions: unknown[] };
    expect(raw.subscriptions).toEqual([]);
  });

  it('用户加过别的东西 → 一个字都不改', async () => {
    const mine = {
      version: 1,
      revision: 3,
      subscriptions: [
        ...LEGACY.subscriptions,
        { venue: 'binance', marketType: 'spot', symbols: ['BTCUSDT'], kinds: ['trade'], tf: ['1h'], since: '-30d' },
      ],
    };
    const root = await withScope(mine);
    const { scope } = await ensureLake(root);
    expect(scope.subscriptions).toHaveLength(2);
    expect(scope.revision).toBe(3);
  });
});
