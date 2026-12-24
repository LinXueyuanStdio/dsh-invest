import { describe, expect, it } from 'vitest';
import { createProviderConfig } from '../src/host/provider-config.ts';

describe('KlineShare provider 配置', () => {
  it('把调用方工作区传给凭据缝，才读得到该工作区的 .env', async () => {
    const roots: Array<string | undefined> = [];
    const backend = createProviderConfig(
      () => ({ credentialRef: 'KLINESHARE_API_KEY' }),
      () => ({
        async resolve(_ref, root) {
          roots.push(root);
          return root === '/ws' ? { value: 'workspace-key' } : undefined;
        },
        async set() {},
      }),
      () => ({}),
    );
    await expect(backend.read('/ws')).resolves.toEqual({ apiKey: 'workspace-key' });
    expect(roots).toEqual(['/ws']);
  });
});
