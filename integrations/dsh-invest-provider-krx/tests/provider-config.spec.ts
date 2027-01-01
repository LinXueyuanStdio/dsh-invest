import { describe, expect, it } from 'vitest';
import { krxHistoryFacet } from '../src/host/history.ts';
import { createProviderConfig } from '../src/host/provider-config.ts';
import { fakePort, priceBody, queryOf } from './helpers.ts';

/** 一个会把「有没有带工作区根」记下来的凭据缝。 */
function seamOf(initial?: string) {
  const store = new Map<string, string>(initial === undefined ? [] : [['DATA_GO_KR_KEY', initial]]);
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

describe('KRX provider 配置', () => {
  it('声明一个必填的 secret 字段，环境引用名是 DATA_GO_KR_KEY', () => {
    const config = createProviderConfig(() => undefined);
    expect(config.id).toBe('krx');
    expect(config.plugin).toBe('dsh-invest-provider-krx');
    expect(config.fields).toEqual([
      expect.objectContaining({ key: 'apiKey', kind: 'secret', required: true, env: 'DATA_GO_KR_KEY' }),
    ]);
  });

  it('把调用方工作区传给凭据缝，才读得到该工作区的 .env', async () => {
    const { seam, roots } = seamOf('vault-key');
    const config = createProviderConfig(() => seam, () => ({}));
    await expect(config.read('/ws')).resolves.toEqual({ apiKey: 'vault-key' });
    expect(roots).toEqual(['/ws']);
  });

  it('凭据缝没有值时退到启动环境', async () => {
    const config = createProviderConfig(() => undefined, () => ({ DATA_GO_KR_KEY: 'env-key' }));
    await expect(config.read()).resolves.toEqual({ apiKey: 'env-key' });
  });

  it('写入走凭据域的 DATA_GO_KR_KEY，并回读新值', async () => {
    const { seam, writes } = seamOf();
    const config = createProviderConfig(() => seam, () => ({}));
    await expect(config.write({ apiKey: '  new-key  ' }, '/ws')).resolves.toEqual({ apiKey: 'new-key' });
    expect(writes).toEqual([{ ref: 'DATA_GO_KR_KEY', value: 'new-key' }]);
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
      body: priceBody([
        { basDt: '20261210', mkp: '83000', hipr: '84500', lopr: '82800', clpr: '84000', trqu: '1200' },
      ]),
    }));
    await krxHistoryFacet({
      environment: () => ({}),
      credentials: () => seam as never,
      intervalMs: 0,
    }).fetch(queryOf('005930', {
      from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 11), limit: 10,
    }), port);
    expect(new URL(port.calls[0]!.url).searchParams.get('serviceKey')).toBe('vault-key');
  });
});
