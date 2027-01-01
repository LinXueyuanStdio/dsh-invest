import { describe, expect, it } from 'vitest';
import { createPolygonAuth } from '../src/host/auth.ts';
import { createProviderConfig } from '../src/host/provider-config.ts';

/** 一个会把「有没有带工作区根」记下来的凭据缝。 */
function seamOf(initial?: string) {
  const store = new Map<string, string>(initial === undefined ? [] : [['POLYGON_API_KEY', initial]]);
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

describe('Polygon provider 配置', () => {
  it('声明一个必填的 secret 字段，环境引用名是 POLYGON_API_KEY', () => {
    const config = createProviderConfig(() => undefined);
    expect(config.id).toBe('polygon');
    expect(config.plugin).toBe('dsh-invest-provider-polygon');
    expect(config.fields).toEqual([
      expect.objectContaining({ key: 'apiKey', kind: 'secret', required: true, env: 'POLYGON_API_KEY' }),
    ]);
  });

  it('把调用方工作区传给凭据缝，才读得到该工作区的 .env', async () => {
    const { seam, roots } = seamOf('vault-key');
    const config = createProviderConfig(() => seam, () => ({}));
    await expect(config.read('/ws')).resolves.toEqual({ apiKey: 'vault-key' });
    expect(roots).toEqual(['/ws']);
  });

  it('凭据域缺席时退到启动环境', async () => {
    const config = createProviderConfig(() => undefined, () => ({ POLYGON_API_KEY: 'env-key' }));
    await expect(config.read()).resolves.toEqual({ apiKey: 'env-key' });
  });

  it('写入走凭据域的 POLYGON_API_KEY，并回读新值', async () => {
    const { seam, writes } = seamOf();
    const config = createProviderConfig(() => seam, () => ({}));
    await expect(config.write({ apiKey: '  new-key  ' }, '/ws')).resolves.toEqual({ apiKey: 'new-key' });
    expect(writes).toEqual([{ ref: 'POLYGON_API_KEY', value: 'new-key' }]);
  });

  it('空值写入表示不改；没有可写凭据域时明确报错', async () => {
    const { seam, writes } = seamOf('kept');
    await createProviderConfig(() => seam, () => ({})).write({ apiKey: '   ' });
    expect(writes).toEqual([]);
    await expect(createProviderConfig(() => undefined, () => ({})).write({ apiKey: 'x' }))
      .rejects.toThrow(/凭据域/);
  });

  it('数据面认证也读凭据缝：settings.configure_provider 写入后取数路径拿得到 Key', async () => {
    const { seam } = seamOf('vault-key');
    const auth = createPolygonAuth({
      environment: () => ({}),
      credentials: () => seam,
    });
    expect(await auth.resolve(undefined)).toBe('vault-key');
  });
});
