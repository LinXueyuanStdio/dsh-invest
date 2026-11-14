import { describe, it } from 'vitest';
import { describeVenue } from '../../../packages/dsh-invest/src/testing.ts';
import { fmpManifests } from '../src/shared/manifest.ts';
import { fixedAuth } from './helpers.ts';

for (const manifest of fmpManifests({ auth: fixedAuth(), intraday: () => true })) {
  for (const check of describeVenue(manifest)) {
    it(`${manifest.id} · ${check.name}`, check.run);
  }
}
