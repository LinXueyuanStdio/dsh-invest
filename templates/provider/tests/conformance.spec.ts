import { it } from 'vitest';
import { describeVenue } from 'dsh-invest/testing';
import { manifest } from '../src/shared/manifest.ts';

for (const check of describeVenue(manifest)) {
  it(check.name, check.run);
}
