/**
 * Vela 的数据源表:每个启用的源都必须由**宿主**提供服务。
 *
 * 为什么这条要钉:Vela 自带内置的 Binance/Coinbase/Hyperliquid provider,它们从
 * 浏览器**直连交易所**拉整份目录(实测 api.binance.com ≈1 MB、api.hyperliquid.xyz
 * ≈0.8 MB,而且每分钟左右重来一次)。只要表里缺一个 key,老图文档里的
 * `BINANCE:BTCUSDT` 就会落到 Vela 的内置实现上 —— 绕开宿主的代理、gzip 与缓存。
 *
 * @module tests/client/chart/providers
 */

import { describe, expect, it } from 'vitest';
import { createVelaProviders, hostProviderFor } from '../../../src/client/chart/vela-controller.ts';

describe('createVelaProviders', () => {
  it('每个启用源只有一个裸 id,而且全部来自宿主', () => {
    const sentinel = { sentinel: true, listSymbols: async () => [] };
    const providers = createVelaProviders(['binance', 'binancefutures', 'coinbase'], [
      // 插件的浏览器直连实现:不再进表(前端不取数)。
      { id: 'coinbase', create: () => sentinel as never },
    ]);
    expect(Object.keys(providers).sort()).toEqual(['binance', 'binancefutures', 'coinbase']);
    for (const id of ['binance', 'binancefutures', 'coinbase']) {
      expect(providers[id]!(), id).toBe(hostProviderFor(id));
      expect(providers[id]!()).not.toBe(sentinel);
    }
    expect(providers['binance.host']).toBeUndefined();
  });

  it('没有列进 providerIds 的源不在表里', () => {
    const providers = createVelaProviders(['binance'], []);
    expect(Object.keys(providers)).toEqual(['binance']);
  });
});
