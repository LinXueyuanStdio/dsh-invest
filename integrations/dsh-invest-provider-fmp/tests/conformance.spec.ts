import { describe, it } from 'vitest';
import { describeVenue, type ExistingVenue } from 'dsh-invest/testing';
import { fmpManifests } from '../src/shared/manifest.ts';
import { fixedAuth } from './helpers.ts';


const manifests = fmpManifests({ auth: fixedAuth(), intraday: () => true });
const existing: ExistingVenue[] = [];
for (const manifest of manifests) {
  // 用例是延后执行的：每次循环必须快照「此前已注册的」，否则所有 manifest 都会看到彼此。
  const known = [...existing];
  for (const check of describeVenue(manifest, { existing: known })) {
    it(`${manifest.id} · ${check.name}`, check.run);
  }
  existing.push({ id: manifest.id, markets: [] });
}
