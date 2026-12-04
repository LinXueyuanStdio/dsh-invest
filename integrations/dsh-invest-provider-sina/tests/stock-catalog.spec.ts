/**
 * `sina.cn` 的 A 股目录：只收 sh/sz，名字/类型/minTick。
 */

import { describe, expect, it } from 'vitest';
import type { EgressPort } from 'dsh-invest';
import { sinaStockCatalogFacet } from '../src/host/stock-catalog.ts';

function fakePort(body: unknown) {
  const urls: string[] = [];
  return {
    urls,
    port: {
      async fetchJson(url: string) {
        urls.push(url);
        return { status: 200, body };
      },
    } as EgressPort,
  };
}

describe('sina.cn stock catalog', () => {
  it('读 hs_a，只留 sh/sz，带名字与 equity', async () => {
    const fake = fakePort([
      { symbol: 'sh600519', name: '贵州茅台', code: '600519' },
      { symbol: 'sz000001', name: '平安银行', code: '000001' },
      { symbol: 'bj920000', name: '安徽凤凰', code: '920000' },
    ]);
    const rows = await sinaStockCatalogFacet().list('stock' as never, fake.port);
    expect(fake.urls[0]).toContain('node=hs_a');
    expect(rows.map((row) => row.ticker)).toEqual(['sh600519', 'sz000001']);
    expect(rows[0]).toMatchObject({ description: '贵州茅台', type: 'equity', mintick: 0.01 });
  });

  it('坏响应抛错', async () => {
    const port = { async fetchJson() { return { status: 502, body: '' }; } } as EgressPort;
    await expect(sinaStockCatalogFacet().list('stock' as never, port)).rejects.toThrow(/HTTP 502/);
  });
});
