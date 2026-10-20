import { describe, expect, it } from 'vitest';
import { createCoreLimitsPolicy } from '../../../src/host/trading/risk.ts';
import { resolvePolicies, resolvePolicyRefs } from '../../../src/host/trading/policy-selection.ts';

const core = createCoreLimitsPolicy();
const deny = {
  id: 'deny:test', version: '2', label: 'Deny',
  evaluate: () => ({ decision: 'allow' as const, code: 'ok', detail: '' }),
};

describe('policy selection', () => {
  it('puts core first, dedupes, and copies versions', () => {
    expect(resolvePolicyRefs(['deny:test', 'deny:test', 'core:limits'], [core, deny])).toEqual([
      { id: 'core:limits', version: '1' },
      { id: 'deny:test', version: '2' },
    ]);
  });

  it('fails closed when a referenced policy or core is missing', () => {
    expect(() => resolvePolicyRefs(['missing'], [core])).toThrow('risk-policy-missing');
    expect(() => resolvePolicyRefs([], [deny])).toThrow('risk-policy-missing');
    expect(() => resolvePolicies([{ id: 'missing' }], [core])).toThrow('risk-policy-missing');
  });

  it('resolves refs to live policies, adding core even when refs omit it', () => {
    expect(resolvePolicies([{ id: 'deny:test', version: '2' }], [core, deny]).map((policy) => policy.id))
      .toEqual(['core:limits', 'deny:test']);
  });
});
