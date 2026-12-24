import { describe, expect, it } from 'vitest';
import { suppliedKey } from '../src/host/key.ts';
import { createProviderConfig } from '../src/host/provider-config.ts';

/** 一个会把「有没有带工作区根」记下来的凭据缝。 */
function seamOf(initial?: string) {
  const store = new Map<string, string>(initial === undefined ? [] : [['TIINGO_API_KEY', initial]]);
  const roots: Array<string | undefined> = [];
  const writes: Array<{ ref: string; value: string }> = [];
  return {
    roots,
    writes,
    seam: {
      async resolve(ref: string, workspaceRoot?: string) {
        roots.push(workspaceRoot);
        const value = store.get(ref);
        return value === undefined ? undefined : { value };
      },
      async set(ref: string, value: string) {
        store.set(ref, value);
        writes.push({ ref, value });
      },
    },
  };
}

describe('Tiingo provider 配置', () => {
  it('声明一个必填的 secret 字段，环境引用名是 TIINGO_API_KEY', () => {
    const config = createProviderConfig(() => undefined);
    expect(config.id).toBe('tiingo');
    expect(config.plugin).toBe('dsh-invest-provider-tiingo');
    expect(config.fields).toEqual([
      expect.objectContaining({ key: 'apiKey', kind: 'secret', required: true, env: 'TIINGO_API_KEY' }),
    ]);
  });

  it('把调用方工作区传给凭据缝，才读得到该工作区的 .env', async () => {
    const { seam, roots } = seamOf('vault-key');
    const config = createProviderConfig(() => seam, () => ({}));
    await expect(config.read('/ws')).resolves.toEqual({ apiKey: 'vault-key' });
    expect(roots).toEqual(['/ws']);
  });

  it('凭据缝没有值时退到启动环境', async () => {
    const config = createProviderConfig(() => undefined, () => ({ TIINGO_API_KEY: 'env-key' }));
    await expect(config.read()).resolves.toEqual({ apiKey: 'env-key' });
  });

  it('写入走凭据域的 TIINGO_API_KEY，并回读新值', async () => {
    const { seam, writes } = seamOf();
    const config = createProviderConfig(() => seam, () => ({}));
    await expect(config.write({ apiKey: '  new-key  ' }, '/ws')).resolves.toEqual({ apiKey: 'new-key' });
    expect(writes).toEqual([{ ref: 'TIINGO_API_KEY', value: 'new-key' }]);
  });

  it('空值写入表示不改；没有可写凭据域时明确报错', async () => {
    const { seam, writes } = seamOf('kept');
    await createProviderConfig(() => seam, () => ({})).write({ apiKey: '   ' });
    expect(writes).toEqual([]);
    await expect(createProviderConfig(() => undefined, () => ({})).write({ apiKey: 'x' }))
      .rejects.toThrow(/凭据域/);
  });

  it('数据面读到的 Key 走同一条凭据缝', async () => {
    const { seam } = seamOf('vault-key');
    expect(await suppliedKey({ credentials: () => seam as never }, undefined)).toEqual({ TIINGO_API_KEY: 'vault-key' });
  });
});
