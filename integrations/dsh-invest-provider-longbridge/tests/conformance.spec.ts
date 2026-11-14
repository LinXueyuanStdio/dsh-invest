import { describe, it } from 'vitest';
import { describeVenue } from '../../../packages/dsh-invest/src/testing.ts';
import type { ExistingVenue } from '../../../packages/dsh-invest/src/shared/invest/validation.ts';
import { longbridgeManifests } from '../src/shared/manifest.ts';

/*
 * 每个 manifest 都跑一遍核心的一致性套件（`dsh-invest/testing`）。
 * 失败时用例名会指明是哪条不变量；新增 provider 时照抄这一份即可。
 */
const manifests = longbridgeManifests();
const existing: ExistingVenue[] = [];
for (const manifest of manifests) {
  // 用例是延后执行的：每次循环必须快照「此前已注册的」，否则所有 manifest 都会看到彼此。
  const known = [...existing];
  for (const check of describeVenue(manifest, { existing: known })) {
    it(`${manifest.id} · ${check.name}`, check.run);
  }
  existing.push({ id: manifest.id, markets: [] });
}
