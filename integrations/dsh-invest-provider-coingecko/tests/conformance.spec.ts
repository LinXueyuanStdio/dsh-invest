import { describe, it } from 'vitest';
import { describeVenue, type ExistingVenue } from 'dsh-invest/testing';
import { coingeckoManifest } from '../src/shared/manifest.ts';

/*
 * 每个 manifest 都跑一遍核心的一致性套件（`dsh-invest/testing`）。
 * 这同时钉住 detail-only manifest 的合法性：`markets` 为空、只有 `detail` 切面。
 */
for (const check of describeVenue(coingeckoManifest())) {
  it(`coingecko · ${check.name}`, check.run);
}
