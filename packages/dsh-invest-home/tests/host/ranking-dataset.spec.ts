import { describe, expect, it } from 'vitest';
import { createRankingDataset, rankingScenes } from '../../src/host/ranking-dataset.ts';
import { HOME_RANKING_SEED, RANKING_DATASET_ID } from '../../src/shared/rankings.ts';
import type { InvestHomeRankingsService } from '../../src/host/ranking-catalog.ts';

describe('榜单控制 dataset 与场景声明', () => {
  it('每条内置榜一个有 itemsPath 校验的场景', () => {
    const scenes = rankingScenes();
    expect(scenes).toHaveLength(HOME_RANKING_SEED.length);
    const first = scenes[0]!;
    const seed = HOME_RANKING_SEED[0]!;
    expect(first.id).toBe(seed.dataset.scene);
    expect(first.validate({ [seed.itemsPath]: [] }, {})).toBe(true);
    expect(first.validate({}, {})).toContain('rows');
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
    expect(provider.control).toBe(true);
    expect(await provider.read!({ params: {} } as never)).toEqual({ entries: [] });
  });
});
