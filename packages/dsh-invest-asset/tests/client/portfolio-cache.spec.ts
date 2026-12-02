/**
 * 组合视图缓存:只做展示加速,坏值不许冒到画面上。
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { readPortfolioCache, writePortfolioCache } from '../../src/client/portfolio-cache.ts';
import { ACCOUNT_WIRE, BODY, STRATEGY_WIRE } from './helpers/fixtures.ts';

const WORKSPACE = '/work/demo';

beforeEach(() => {
  window.localStorage.clear();
});

describe('组合缓存', () => {
  it('写进去的帧能原样读回来', () => {
    writePortfolioCache(WORKSPACE, {
      portfolios: BODY.portfolios,
      failures: BODY.failures,
      updatedAt: 1_760_000_000_000,
    });
    const cached = readPortfolioCache(WORKSPACE);
    expect(cached?.updatedAt).toBe(1_760_000_000_000);
    expect(cached?.portfolios.map((view) => view.id)).toEqual([ACCOUNT_WIRE.id, STRATEGY_WIRE.id]);
    expect(cached?.failures).toEqual(BODY.failures);
  });

  it('按工作区分开:另一个工作区读不到这一份', () => {
    writePortfolioCache(WORKSPACE, { portfolios: BODY.portfolios, failures: [], updatedAt: 1 });
    expect(readPortfolioCache('/work/other')).toBeUndefined();
  });

  it('坏 JSON / 形状不认 / 版本前缀不同 → 当作没有缓存', () => {
    window.localStorage.setItem('dsh-invest-asset:portfolios:v1:/work/demo', '{oops');
    expect(readPortfolioCache(WORKSPACE)).toBeUndefined();

    window.localStorage.setItem('dsh-invest-asset:portfolios:v1:/work/demo', JSON.stringify({
      portfolios: [{ id: 'acct:x' }],
      failures: [],
      updatedAt: 1,
    }));
    expect(readPortfolioCache(WORKSPACE)).toBeUndefined();

    window.localStorage.setItem('dsh-invest-asset:portfolios:v0:/work/demo', JSON.stringify({
      portfolios: BODY.portfolios,
      failures: [],
      updatedAt: 1,
    }));
    expect(readPortfolioCache(WORKSPACE)).toBeUndefined();
  });
});
