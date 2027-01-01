import { describe, expect, it } from 'vitest';
import { jpxHistoryFacet } from '../src/host/history.ts';
import { createProviderConfig } from '../src/host/provider-config.ts';
import { fakePort, jquantsBody, queryOf } from './helpers.ts';

/** 一个会把「有没有带工作区根」记下来的凭据缝。 */
function seamOf(initial?: string) {
  const store = new Map<string, string>(initial === undefined ? [] : [['JQUANTS_API_KEY', initial]]);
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

describe('JPX provider 配置', () => {
  it('声明一个必填的 secret 字段，环境引用名是 JQUANTS_API_KEY', () => {
    const config = createProviderConfig(() => undefined);
    expect(config.id).toBe('jpx');
    expect(config.plugin).toBe('dsh-invest-provider-jpx');
    expect(config.fields).toEqual([
      expect.objectContaining({ key: 'apiKey', kind: 'secret', required: true, env: 'JQUANTS_API_KEY' }),
    ]);
  });

  it('把调用方工作区传给凭据缝，才读得到该工作区的 .env', async () => {
    const { seam, roots } = seamOf('vault-key');
    const config = createProviderConfig(() => seam, () => ({}));
    await expect(config.read('/ws')).resolves.toEqual({ apiKey: 'vault-key' });
    expect(roots).toEqual(['/ws']);
  });

  it('凭据缝没有值时退到启动环境', async () => {
    const config = createProviderConfig(() => undefined, () => ({ JQUANTS_API_KEY: 'env-key' }));
    await expect(config.read()).resolves.toEqual({ apiKey: 'env-key' });
  });

  it('写入走凭据域的 JQUANTS_API_KEY，并回读新值', async () => {
    const { seam, writes } = seamOf();
    const config = createProviderConfig(() => seam, () => ({}));
    await expect(config.write({ apiKey: '  new-key  ' }, '/ws')).resolves.toEqual({ apiKey: 'new-key' });
    expect(writes).toEqual([{ ref: 'JQUANTS_API_KEY', value: 'new-key' }]);
  });

  it('空值写入表示不改；没有可写凭据域时明确报错', async () => {
    const { seam, writes } = seamOf('kept');
    await createProviderConfig(() => seam, () => ({})).write({ apiKey: '   ' });
    expect(writes).toEqual([]);
    await expect(createProviderConfig(() => undefined, () => ({})).write({ apiKey: 'x' }))
      .rejects.toThrow(/凭据域/);
  });

  it('数据面认证读凭据缝：settings.configure_provider 写入后日线能拿到 Key', async () => {
    const { seam } = seamOf('vault-key');
    const port = fakePort(() => ({
      status: 200,
      body: jquantsBody([
        { date: '2026-12-09', o: 3000, h: 3050, l: 2980, c: 3010, v: 1000 },
      ]),
    }));
    await jpxHistoryFacet({
      environment: () => ({}),
      credentials: () => seam as never,
      intervalMs: 0,
    }).fetch(queryOf('7203', {
      from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 11), limit: 10,
    }), port);
    expect(port.calls[0]?.headers?.['x-api-key']).toBe('vault-key');
  });
});
