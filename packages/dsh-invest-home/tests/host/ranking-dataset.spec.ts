import { describe, expect, it } from 'vitest';
import { createRankingDataset, rankingScenes } from '../../src/host/ranking-dataset.ts';
import { HOME_RANKING_SEED, RANKING_DATASET_ID } from '../../src/shared/rankings.ts';
import type { InvestHomeRankingsService } from '../../src/host/ranking-catalog.ts';

describe('榜单控制 dataset 与场景声明', () => {
  it('每条内置榜只接受自己的行标识，允许显式空榜和部分可用的行', () => {
    const scenes = new Map(rankingScenes().map(scene => [scene.id, scene]));
    for (const seed of HOME_RANKING_SEED) {
      const scene = scenes.get(seed.dataset.scene!)!;
      const check = (...rows: unknown[]) => scene.validate({ [seed.itemsPath]: rows });
      const field = seed.idPath;
      expect(check(), seed.id).toBe(true);
      expect(check(null, {}, { [field]: '   ' }, { [field]: 123001 }), seed.id).toContain(field);
      expect(check({}, { [field]: '123001' }), seed.id).toBe(true);
    }
  });

  it('同一类目允许不同的行路径、标识路径和格式约束', () => {
    const base = HOME_RANKING_SEED[0]!;
    const [first, second] = rankingScenes([
      { ...base, itemsPath: 'rows', idPath: 'ticker' },
      {
        ...base, id: 'demo:custom', dataset: { id: 'demo:list', scene: 'home:ranking:demo.custom' },
        itemsPath: 'group.items', idPath: 'instrument.code', acceptId: id => id.startsWith('SZ'),
      },
    ]);
    const data = { rows: [{ ticker: '000001' }], group: { items: [{ instrument: { code: 'SZ000001' } }] } };
    expect(first!.validate(data)).toBe(true);
    expect(second!.validate(data)).toBe(true);
    expect(second!.validate({ group: { items: [{ ticker: '000001' }, { instrument: { code: '000001' } }] } }))
      .toContain('instrument.code');
  });

  it('可转债要求六位字符串 code，不能用 ticker 代替', () => {
    const scene = rankingScenes().find(one => one.id === 'home:ranking:sina.convertible-gainers')!;
    expect(scene.validate({ rows: [{ ticker: '113050' }, { code: '12345' }, { code: 'abcdef' }] })).toContain('code');
    expect(scene.validate({ rows: [{ code: '113050' }] })).toBe(true);
  });

  it('分组失败只拒绝被点名的榜，其他组仍可用', () => {
    const scenes = new Map(rankingScenes().map(scene => [scene.id, scene]));
    const data = { losers: [], netOutflow: [], unavailable: ['losers'] };
    expect(scenes.get('home:ranking:eastmoney.a-share-losers')!.validate(data)).toContain('losers');
    expect(scenes.get('home:ranking:eastmoney.a-share-net-outflow')!.validate(data)).toBe(true);
  });

  it('每条内置榜一个有 itemsPath 校验的场景', () => {
    const scenes = rankingScenes();
    expect(scenes).toHaveLength(HOME_RANKING_SEED.length);
    const first = scenes[0]!;
    const seed = HOME_RANKING_SEED[0]!;
    expect(first.id).toBe(seed.dataset.scene);
    expect(first.validate({ [seed.itemsPath]: [] })).toBe(true);
    expect(first.validate({})).toContain(seed.itemsPath);
  });

  it('多源榜把候选顺序写进场景声明', () => {
    const byId = new Map(rankingScenes().map((scene) => [scene.id, scene]));
    expect(byId.get('home:ranking:eastmoney.a-share-losers')?.order)
      .toEqual(['eastmoney:a-share-movers', 'sina:a-share-losers']);
    expect(byId.get('home:ranking:dsh-invest-home.crypto-gainers')?.order)
      .toEqual(['coingecko:top-coins', 'binance:top-tickers']);
    expect(byId.get('home:ranking:eastmoney.sector-concept')?.order)
      .toEqual(['eastmoney:hotspots', 'sina:concept-boards']);
    expect(byId.get('home:ranking:eastmoney.hk-gainers')?.order)
      .toEqual(['eastmoney:hk-movers', 'sina:hk-gainers']);
    expect(byId.get('home:ranking:dsh-invest-home.futures-czce')?.order)
      .toEqual(['czce:futures-daily', 'sina:futures-movers']);
  });

  it('没有显式候选顺序的榜也把种子主源排在第一位', () => {
    const byId = new Map(rankingScenes().map((scene) => [scene.id, scene]));
    for (const seed of HOME_RANKING_SEED) {
      expect(byId.get(seed.dataset.scene!)?.order?.[0]).toBe(seed.dataset.id);
    }
    expect(byId.get('home:ranking:sina.convertible-gainers')?.order)
      .toEqual(['sina:convertibles']);
  });

  it('场景标题写成界面路径，类目与榜名都在', () => {
    const titles = new Map(rankingScenes().map((scene) => [scene.id, scene.title]));
    expect(titles.get('home:ranking:eastmoney.a-share-gainers')).toEqual({
      zh: '主页 > 榜单 > A股 > 涨幅',
      en: 'Home > Rankings > A-shares > Gainers',
    });
    expect(titles.get('home:ranking:sina.world-indices')).toEqual({
      zh: '主页 > 榜单 > 全球 > 全球指数',
      en: 'Home > Rankings > Global > World indices',
    });
    for (const title of titles.values()) {
      expect(title.zh.startsWith('主页 > 榜单 > ')).toBe(true);
      expect(title.en.startsWith('Home > Rankings > ')).toBe(true);
    }
  });

  it('控制 dataset 读出当前视图', async () => {
    const service: InvestHomeRankingsService = {
      register: () => () => {},
      views: () => [],
      subscribe: () => () => {},
      features: ['rankings'],
    };
    const provider = createRankingDataset(service);
    expect(provider.id).toBe(RANKING_DATASET_ID);
    expect(provider.plugin).toBe('dsh-invest-home');
    expect(provider.control).toBe(true);
    expect(await provider.read!({ params: {} } as never)).toEqual({ entries: [] });
  });
});
