import { describe, expect, it } from 'vitest';
import type { DatasetProvider, InvestHostCtx } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

describe('apply', () => {
  it('注册一个 dataset，撤销后清空', () => {
    const datasets: DatasetProvider[] = [];
    const disposers: Array<() => void> = [];
    const ctx = {
      effect(run: () => (() => void) | void) {
        const dispose = run();
        disposers.push(typeof dispose === 'function' ? dispose : () => {});
      },
      invest: {
        provideDatasets(batch: readonly DatasetProvider[]) {
          datasets.push(...batch);
          return () => { datasets.splice(0, datasets.length); };
        },
      },
    } as unknown as InvestHostCtx;

    expect(name).toBe('dsh-invest-provider-sina');
    expect(inject).toEqual(['invest']);
    apply(ctx);
    expect(datasets.map((one) => one.id)).toEqual([
      'sina:global',
      'sina:cross-asset',
      'sina:hk',
      'sina:us',
      'sina:world-indices',
      'sina:futures',
      'sina:metals',
      'sina:convertibles',
      'sina:etf-quotes',
      'sina:a-share-movers',
      'sina:index-constituents',
      'sina:board-members',
      'sina:option-chain',
      'sina:adjust-factor',
      'sina:lockup',
      'sina:news-roll',
      'sina:a-share-rankings',
      'sina:a-share-losers',
      'sina:a-share-inflow',
      'sina:a-share-outflow',
      'sina:sector-boards',
      'sina:concept-boards',
      'sina:hotspots',
      'sina:hk-gainers',
      'sina:hk-losers',
      'sina:hk-movers',
      'sina:futures-movers',
      'sina:world-fx',
      'sina:world-extra',
      'sina:futures-closes',
      'sina:signal-minutes',
      'sina:reverse-repo-closes',
      'sina:board-quote',
    ]);
    for (const dispose of disposers) dispose();
    expect(datasets).toEqual([]);
  });
});

describe('apply 场景自荐', () => {  it('核心有 provideSceneBinding 时绑定 market:global', () => {
    const bindings: Array<{ scene: string; sceneVersion: number; source: string; plugin: string; adapt?: unknown }> = [];
    const ctx = {
      effect(run: () => (() => void) | void) { run(); },
      invest: {
        provideDatasets() { return () => {}; },
        provideSceneBinding(binding: { scene: string; sceneVersion: number; source: string; plugin: string; adapt?: unknown }) {
          bindings.push(binding);
          return () => {};
        },
      },
    } as unknown as InvestHostCtx;
    apply(ctx);
    const adapters = (bindings as import('dsh-invest').SceneBinding[]).filter((one) => one.adapt);
    expect(adapters).toHaveLength(18);
    for (const { scene, source, adapt } of adapters) {
      const key = source === 'sina:futures-movers' ? 'quotes' : 'rows';
      const label = `${source} → ${scene}`;
      for (const bad of [{ unrelated: true }, null, { [key]: {} }, { [key]: [{ unrelated: true }] }]) {
        expect(() => adapt!(bad), label).toThrow();
      }
      // 成交额加权榜必须有可用成交额，其余映射允许显式空数组。
      if (scene !== 'market:sector-flow') expect(() => adapt!({ [key]: [] }), label).not.toThrow();
    }
    expect(bindings).toEqual(expect.arrayContaining([
      { scene: 'market:global', sceneVersion: 1, source: 'sina:global', plugin: name },
      expect.objectContaining({ scene: 'market:cross-asset:dxy', sceneVersion: 1, source: 'sina:cross-asset', plugin: name }),
      expect.objectContaining({ scene: 'market:cross-asset:wti', sceneVersion: 1, source: 'sina:cross-asset', plugin: name }),
      expect.objectContaining({ scene: 'market:cross-asset:brent', sceneVersion: 1, source: 'sina:cross-asset', plugin: name }),
      expect.objectContaining({ scene: 'market:cross-asset:gold', sceneVersion: 1, source: 'sina:cross-asset', plugin: name }),
      { scene: 'market:world-indices', sceneVersion: 1, source: 'sina:world-indices', plugin: name },
      { scene: 'market:hk-quotes', sceneVersion: 1, source: 'sina:hk', plugin: name },
      { scene: 'market:us-quotes', sceneVersion: 1, source: 'sina:us', plugin: name },
      { scene: 'market:etf-ranking', sceneVersion: 1, source: 'sina:etf-quotes', plugin: name },
      { scene: 'market:convertible-ranking', sceneVersion: 1, source: 'sina:convertibles', plugin: name },
      { scene: 'market:futures', sceneVersion: 1, source: 'sina:futures', plugin: name },
      { scene: 'market:metals', sceneVersion: 1, source: 'sina:metals', plugin: name },
      { scene: 'instrument:option-chain', sceneVersion: 1, source: 'sina:option-chain', plugin: name },
      { scene: 'home:ranking:eastmoney.etf-amount', sceneVersion: 1, source: 'sina:etf-quotes', plugin: name },
      { scene: 'home:ranking:eastmoney.etf-gainers', sceneVersion: 1, source: 'sina:etf-quotes', plugin: name },
      { scene: 'home:ranking:eastmoney.etf-losers', sceneVersion: 1, source: 'sina:etf-quotes', plugin: name },
      expect.objectContaining({ scene: 'home:ranking:eastmoney.a-share-gainers', sceneVersion: 1, source: 'sina:a-share-movers', plugin: name }),
      expect.objectContaining({ scene: 'market:a-share-movers', sceneVersion: 1, source: 'sina:a-share-movers', plugin: name }),
      { scene: 'instrument:index-constituents', sceneVersion: 1, source: 'sina:index-constituents', plugin: name },
      { scene: 'home:today', sceneVersion: 1, source: 'sina:news-roll', plugin: name },
      expect.objectContaining({ scene: 'home:hot-stocks', sceneVersion: 1, source: 'sina:a-share-movers', plugin: name }),
      { scene: 'home:hot-sectors', sceneVersion: 1, source: 'sina:sector-boards', plugin: name },
      { scene: 'home:capital-flow', sceneVersion: 1, source: 'sina:a-share-inflow', plugin: name },
      expect.objectContaining({ scene: 'home:ranking:eastmoney.a-share-losers', sceneVersion: 1, source: 'sina:a-share-losers', plugin: name }),
      { scene: 'home:ranking:eastmoney.a-share-main-inflow', sceneVersion: 1, source: 'sina:a-share-inflow', plugin: name },
      expect.objectContaining({ scene: 'home:ranking:eastmoney.a-share-net-outflow', sceneVersion: 1, source: 'sina:a-share-outflow', plugin: name }),
      { scene: 'home:ranking:eastmoney.sector-gainers', sceneVersion: 1, source: 'sina:sector-boards', plugin: name },
      expect.objectContaining({ scene: 'home:ranking:eastmoney.sector-industry', sceneVersion: 1, source: 'sina:sector-boards', plugin: name }),
      expect.objectContaining({ scene: 'home:ranking:eastmoney.sector-concept', sceneVersion: 1, source: 'sina:concept-boards', plugin: name }),
      expect.objectContaining({ scene: 'home:ranking:eastmoney.hk-gainers', sceneVersion: 1, source: 'sina:hk-gainers', plugin: name }),
      expect.objectContaining({ scene: 'home:ranking:eastmoney.hk-losers', sceneVersion: 1, source: 'sina:hk-losers', plugin: name }),
      expect.objectContaining({ scene: 'home:ranking:dsh-invest-home.futures-cffex', sceneVersion: 1, source: 'sina:futures-movers', plugin: name }),
      expect.objectContaining({ scene: 'home:ranking:dsh-invest-home.futures-shfe', sceneVersion: 1, source: 'sina:futures-movers', plugin: name }),
      expect.objectContaining({ scene: 'home:ranking:dsh-invest-home.futures-czce', sceneVersion: 1, source: 'sina:futures-movers', plugin: name }),
      expect.objectContaining({ scene: 'home:ranking:dsh-invest-home.futures-ine', sceneVersion: 1, source: 'sina:futures-movers', plugin: name }),
    ]));
    expect(bindings).toContainEqual(expect.objectContaining({ scene: 'market:hk-movers', source: 'sina:hk-movers' }));
    expect(bindings).toContainEqual(expect.objectContaining({ scene: 'market:hotspots', source: 'sina:hotspots' }));
    expect(bindings).toHaveLength(56);
    for (const scene of ['instrument:board-members', 'instrument:board-quote']) {
      const binding = (bindings as import('dsh-invest').SceneBinding[]).find(one => one.scene === scene)!;
      expect(binding.supports!({ params: { board: 'gn_TOPCon' } })).toBe(true);
      expect(binding.supports!({ params: { board: 'BK0475' } })).toBe(false);
    }
    for (const id of ['signal-minutes', 'reverse-repo-closes']) {
      expect(bindings).toContainEqual(expect.objectContaining({ scene: 'market:' + id, source: 'sina:' + id, sceneVersion: 1 }));
    }
    expect(bindings).toContainEqual(expect.objectContaining({ scene: 'market:futures-closes', source: 'sina:futures-closes' }));
    expect(bindings).toContainEqual(expect.objectContaining({ scene: 'market:world-fx', source: 'sina:world-fx' }));
    const boards = bindings.filter(b => b.scene === 'market:sector-flow') as import('dsh-invest').SceneBinding[];
    expect(boards.map(b => b.source)).toEqual(['sina:sector-boards', 'sina:concept-boards']);
    for (const [i, boardType] of ['industry', 'concept'].entries()) {
      const binding = boards[i]!;
      const accepts = (type: string, period: string) => binding.supports!({ params: { boardType: type, period, limit: 100 } });
      expect(accepts(boardType, 'today')).toBe(true);
      expect(accepts('region', 'today')).toBe(false);
      expect(accepts(boardType, '5d')).toBe(false);
      const row = { name: 'A', code: 'new_a', amount: 500, changePct: 1 };
      expect(binding.adapt!({ rows: [row, { name: 'B' }] })).toEqual({
        boardType, period: 'today', weight: 'turnover', rows: [row],
      });
    }
    expect(bindings).toContainEqual(expect.objectContaining({ scene: 'calendar:lockup', source: 'sina:lockup' }));
    expect(bindings.some((one) => one.scene === 'market:a-share-lockup' && one.source === 'sina:lockup')).toBe(true);
    const gainers = bindings.find((one) => one.scene === 'home:ranking:eastmoney.a-share-gainers');
    expect(typeof gainers?.adapt).toBe('function');
    expect(bindings).toContainEqual(expect.objectContaining({ scene: 'market:a-share-movers', source: 'sina:a-share-rankings' }));
    const movers = bindings.find((one) => one.scene === 'market:a-share-movers' && one.source === 'sina:a-share-movers');
    expect(typeof movers?.adapt).toBe('function');
  });
});

describe('apply venue 注册', () => {
  it('核心有 provideVenues 时注册 sina.futures，撤销后清空', () => {
    const manifests: Array<{ id: string; plugin?: string; assetClass?: string }> = [];
    const disposers: Array<() => void> = [];
    const ctx = {
      effect(run: () => (() => void) | void) {
        const dispose = run();
        disposers.push(typeof dispose === 'function' ? dispose : () => {});
      },
      invest: {
        provideDatasets() { return () => {}; },
        provideVenues(batch: readonly { id: string; plugin?: string; assetClass?: string }[]) {
          manifests.push(...batch);
          return () => { manifests.splice(0, manifests.length); };
        },
      },
    } as unknown as InvestHostCtx;
    apply(ctx);
    expect(manifests.map((one) => one.id)).toEqual(['sina.cn', 'sina.cn.etf', 'sina.cn.index', 'sina.board', 'sina.futures', 'sina.index.world']);
    expect(manifests[0]?.plugin).toBe(name);
    expect(manifests.find((one) => one.id === 'sina.cn.etf')?.assetClass).toBe('etf');
    expect(manifests.find((one) => one.id === 'sina.cn.index')?.assetClass).toBe('index');
    for (const dispose of disposers) dispose();
    expect(manifests).toEqual([]);
  });
});
