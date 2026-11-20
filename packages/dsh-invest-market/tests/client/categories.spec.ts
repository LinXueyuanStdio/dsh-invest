/**
 * 分类注册表的纯数据：十项、顺序、文案 key 与覆盖度。
 *
 * @module dsh-invest-market/tests/client/categories
 */

import { describe, expect, it } from 'vitest';
import {
  CATEGORY_META,
  DEFAULT_CATEGORY_ID,
  MARKET_CATEGORY_IDS,
} from '../../src/client/category-meta.ts';
import { DICT_EN } from '../../src/client/i18nEn.ts';
import { DICT_ZH } from '../../src/client/i18nZh.ts';

/** 两份字典按普通表读（key 的完整性由类型保证，这里查值存在）。 */
const DICTS: ReadonlyArray<readonly [string, Record<string, string>]> = [
  ['zh', DICT_ZH as unknown as Record<string, string>],
  ['en', DICT_EN as unknown as Record<string, string>],
];

describe('分类注册表', () => {
  it('十项、顺序固定：全球/A 股/港股/美股/加密货币/ETF/期货/黄金/可转债/全部分类', () => {
    const expected = [
      'global', 'a-share', 'hk', 'us', 'crypto',
      'etf', 'futures', 'gold', 'convertible', 'all',
    ];
    expect(CATEGORY_META.map((one) => one.id)).toEqual(expected);
    expect(MARKET_CATEGORY_IDS).toEqual(expected);
    expect(DEFAULT_CATEGORY_ID).toBe('global');
  });

  it('每一类的文案 key 在中文与英文字典里都有值', () => {
    for (const meta of CATEGORY_META) {
      const keys = [
        meta.titleKey,
        meta.summaryKey,
        ...(meta.providerKey === undefined ? [] : [meta.providerKey]),
      ];
      for (const key of keys) {
        for (const [name, dict] of DICTS) {
          expect(dict[key], `${name} 缺少 ${key}`).toBeTypeOf('string');
        }
      }
    }
  });

  it('覆盖度与数据源自洽：none 不订阅任何 dataset，且必须说明缺什么', () => {
    for (const meta of CATEGORY_META) {
      if (meta.coverage === 'none') {
        expect(meta.datasets, `${meta.id} 没有数据源却声明了 dataset`).toEqual([]);
        expect(meta.providerKey, `${meta.id} 缺 provider 说明`).toBeTypeOf('string');
      }
      if (meta.coverage === 'partial') {
        expect(meta.datasets.length, `${meta.id} 部分覆盖却没有数据源`).toBeGreaterThan(0);
        expect(meta.assets?.length ?? 0, `${meta.id} 部分覆盖却没有资产`).toBeGreaterThan(0);
        expect(meta.providerKey, `${meta.id} 部分覆盖却没有缺口说明`).toBeTypeOf('string');
      }
      // 声明了 dataset 的分类，dataset id 必须是 `<plugin>:<local>`。
      for (const id of meta.datasets) expect(id).toMatch(/^[a-z-]+:[a-z0-9-]+$/);
    }
  });

  it('覆盖分工与现有 provider 一致', () => {
    const byId = new Map(CATEGORY_META.map((one) => [one.id, one]));
    expect(byId.get('global')?.coverage).toBe('full');
    expect(byId.get('a-share')?.coverage).toBe('full');
    for (const id of ['hk', 'us', 'futures', 'gold'] as const) {
      expect(byId.get(id)?.coverage).toBe('partial');
    }
    for (const id of ['crypto', 'etf', 'convertible'] as const) {
      expect(byId.get(id)?.coverage).toBe('none');
    }
  });

  it('部分覆盖的分类都从 sina:global 取数，并点名自己那几条资产', () => {
    const partial = CATEGORY_META.filter((one) => one.coverage === 'partial');
    expect(partial.length).toBe(4);
    for (const meta of partial) {
      expect(meta.datasets).toContain('sina:global');
      expect(meta.assets?.length).toBeGreaterThan(0);
    }
    // 期货是布伦特 + 纽约金；黄金只有纽约金。
    const futures = partial.find((one) => one.id === 'futures');
    expect(futures?.assets).toEqual(['brent', 'newYorkGold']);
    const gold = partial.find((one) => one.id === 'gold');
    expect(gold?.assets).toEqual(['newYorkGold']);
  });
});
