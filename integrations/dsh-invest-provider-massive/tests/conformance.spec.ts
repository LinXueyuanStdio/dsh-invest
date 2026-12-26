import { it } from 'vitest';
import { describeVenue } from 'dsh-invest/testing';
import { createTokenGate } from '../src/host/gate.ts';
import { massiveManifests } from '../src/shared/manifest.ts';

const auth = { environment: () => ({ MASSIVE_API_KEY: 'k' }) };
const gate = createTokenGate({ limit: 1, windowMs: 60_000, now: () => 0, waitMs: 0 });
for (const manifest of massiveManifests({ auth, gate, stream: 'realtime', optionUnderlyings: ['SPY'] })) {
  for (const check of describeVenue(manifest)) it(`${manifest.id} · ${check.name}`, check.run);
}
