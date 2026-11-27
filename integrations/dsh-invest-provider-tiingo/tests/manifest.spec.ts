import { describe, expect, it } from 'vitest';
import { createTokenGate } from '../src/host/gate.ts';
import { tiingoManifests } from '../src/shared/manifest.ts';

const auth = { headers: () => ({ Authorization: 'Token k' }) };
const gate = createTokenGate({ limit: 1, windowMs: 60_000, now: () => 0, waitMs: 0 });

describe('tiingoManifests', () => {
  it('一个美股 venue，caps 固定', () => {
    const manifests = tiingoManifests({ auth, gate });
    expect(manifests.map((one) => one.id)).toEqual(['tiingo']);
    expect(manifests[0]!.facets.history!.caps).toEqual({
      timeframes: ['1m', '5m', '15m', '30m', '60m', '1d'],
      pageSize: 5000,
      adjust: ['none'],
      planes: { stock: 'stock:us' },
    });
  });
});
