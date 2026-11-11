import { describe, expect, it, vi } from 'vitest';
import { projectExecution } from '../../../src/host/invest/execution.ts';
import type { ExecutionFacet } from '../../../src/shared/invest/manifest.ts';
import { sampleManifest } from '../../shared/invest/helpers.ts';

const facet = (): ExecutionFacet => ({
  caps: { modes: ['testnet', 'live'], markets: ['etf'], methods: ['createOrder'] },
  credential: [],
  create: vi.fn((mode) => ({ id: `${mode}:sse:etf`, modes: [mode], mode }) as never),
});

describe('projectExecution', () => {
  it('每个 mode 一个工厂，id 用规范 marketKey，create 转发 scope', () => {
    const f = facet();
    const factories = projectExecution(sampleManifest(), f);
    expect(factories.map((one) => one.id)).toEqual(['testnet:sse:etf', 'live:sse:etf']);
    const scope = { root: '/tmp', now: () => 1, egress: async () => async () => ({ ok: true }) } as never;
    factories[1]!.create(scope);
    expect(f.create).toHaveBeenCalledWith('live', scope);
  });
});
