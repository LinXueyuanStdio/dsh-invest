import { describe, it } from 'vitest';
import { describeVenue } from '../../../packages/dsh-invest/src/testing.ts';
import { longbridgeManifests } from '../src/shared/manifest.ts';

/*
 * 每个 manifest 都跑一遍核心的一致性套件（`dsh-invest/testing`）。
 * 失败时用例名会指明是哪条不变量；新增 provider 时照抄这一份即可。
 */
for (const manifest of longbridgeManifests()) {
  for (const check of describeVenue(manifest)) {
    it(`${manifest.id} · ${check.name}`, check.run);
  }
}
