import { describe, expect, it } from 'vitest';
import { createProviderConfig, type CredentialFace } from '../src/host/provider-config.ts';

interface Seam {
  resolve(ref: string, workspaceRoot?: string): Promise<{ value?: string } | undefined>;
  set(ref: string, value: string): Promise<void>;
}

function seamOf(initial?: string): { seam: Seam; sets: Array<[string, string]>; roots: Array<string | undefined>; current: () => string | undefined } {
  let value = initial;
  const sets: Array<[string, string]> = [];
  const roots: Array<string | undefined> = [];
  return {
    seam: {
      async resolve(_ref, workspaceRoot) {
        roots.push(workspaceRoot);
        return value === undefined ? undefined : { value };
      },
      async set(ref, next) {
        sets.push([ref, next]);
        value = next;
      },
    },
    sets,
    roots,
    current: () => value,
  };
}

describe('createProviderConfig', () => {
  it('一个 secret 字段：apiKey / CG 的 COINGLASS_API_KEY', () => {
    const backend = createProviderConfig(() => undefined, () => ({}));
    expect(backend.id).toBe('coinglass');
    expect(backend.plugin).toBe('dsh-invest-provider-coinglass');
    expect(backend.label).toEqual({ zh: 'CoinGlass', en: 'CoinGlass' });
    expect(backend.fields).toEqual([{
      key: 'apiKey',
      label: { zh: 'CoinGlass API Key', en: 'CoinGlass API key' },
      kind: 'secret',
      required: true,
      env: 'COINGLASS_API_KEY',
    }]);
  });

  it('read 从凭据缝读当前 Key，并把 workspaceroot 传下去', async () => {
    const state = seamOf('seam-key');
    const backend = createProviderConfig(() => state.seam, () => ({}));
    expect(await backend.read('/w')).toEqual({ apiKey: 'seam-key' });
    expect(state.roots).toEqual(['/w']);
  });

  it('凭据缝没有时退回环境变量；都没有则为空串', async () => {
    const backend = createProviderConfig(() => seamOf().seam, () => ({ COINGLASS_API_KEY: 'env-key' }));
    expect(await backend.read()).toEqual({ apiKey: 'env-key' });

    const empty = createProviderConfig(() => undefined, () => ({}));
    expect(await empty.read()).toEqual({ apiKey: '' });
  });

  it('write trim 后写进凭据域，返回新值', async () => {
    const state = seamOf('old');
    const backend = createProviderConfig(() => state.seam, () => ({}));
    expect(await backend.write({ apiKey: ' new-key ' })).toEqual({ apiKey: 'new-key' });
    expect(state.sets).toEqual([['COINGLASS_API_KEY', 'new-key']]);
    expect(state.current()).toBe('new-key');
  });

  it('空值写入不改，不会清掉已有 Key', async () => {
    const state = seamOf('existing');
    const backend = createProviderConfig(() => state.seam, () => ({}));
    expect(await backend.write({ apiKey: '' })).toEqual({ apiKey: 'existing' });
    expect(state.sets).toEqual([]);
  });

  it('没有可写的凭据域时写入抛错', async () => {
    const backend = createProviderConfig(() => undefined, () => ({}));
    await expect(backend.write({ apiKey: 'k' })).rejects.toThrow(/凭据域/u);
  });
});

/** 类型核查：CredentialFace 只需要 resolve + set。 */
const face: CredentialFace = {
  resolve: async () => undefined,
  set: async () => {},
};
void face;
