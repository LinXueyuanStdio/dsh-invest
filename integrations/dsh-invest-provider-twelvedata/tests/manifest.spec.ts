import { describe, expect, it } from 'vitest';
import { createTokenGate } from '../src/host/gate.ts';
import { twelveManifests } from '../src/shared/manifest.ts';

const auth = { resolve: async () => 'k' };
const gate = createTokenGate({ limit: 1, windowMs: 60_000, now: () => 0, waitMs: 0 });

describe('twelveManifests', () => {
  it('一个美股 venue，caps 固定', () => {
    const manifests = twelveManifests({ auth, gate });
    expect(manifests.map((one) => one.id)).toEqual(['twelvedata']);
    expect(manifests[0]!.facets.history!.caps).toEqual({
      timeframes: ['1m', '5m', '15m', '30m', '60m', '1d'],
      pageSize: 5000,
      adjust: ['none'],
      planes: { stock: 'stock:us' },
    });
    expect(manifests[0]!.requiresApiKey).toBe(true);
  });
});
