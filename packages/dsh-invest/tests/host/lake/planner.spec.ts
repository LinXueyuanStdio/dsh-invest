import { describe, expect, it } from 'vitest';
import type { ScopeFile } from '../../../src/host/lake/scope.ts';
import { expandScope, planBackfill } from '../../../src/host/lake/planner.ts';
import { DEFAULT_SCOPE } from '../../../src/host/lake/scope.ts';
import type { Universe } from '../../../src/host/lake/planner.ts';
import type { SeriesCoverage } from '../../../src/host/lake/coverage.ts';
import type { SeriesKey } from '../../../src/host/lake/types.ts';

const DAY = 86_400_000;
const now = Date.UTC(2026, 9, 26);
const universe: Universe = { venue: 'binance', marketType: 'usdm', symbols: ['BTCUSDT', 'ETHUSDT'] };

function key(symbol: string): SeriesKey {
  return { venue: 'binance', marketType: 'usdm', symbol, kind: 'trade', tf: '5m' };
}

describe('lake planner', () => {
  it('展开 *，未知代码只 warn', () => {
    const scope = {
      version: 1 as const,
      revision: 1,
      subscriptions: [
        { venue: 'binance', marketType: 'usdm', symbols: '*' as const, kinds: ['trade' as const], tf: ['5m' as const], since: '-90d' },
        { venue: 'binance', marketType: 'usdm', symbols: ['DOGEUSDT'], kinds: ['trade' as const], tf: ['5m' as const], since: '-90d' },
      ],
    };
    const { series, warnings } = expandScope(scope, () => universe);
    expect(series.map((s) => s.symbol)).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('DOGEUSDT');
  });

  it('无覆盖时先 forward 后 backward，按 since 截止', async () => {
    const since = now - 365 * DAY;
    const plans = await planBackfill({
      keys: [key('BTCUSDT')],
      coverage: async () => undefined,
      sinceMs: since,
      now,
    });
    expect(plans[0]?.direction).toBe('forward');
    expect(plans[0]?.from).toBe(now - 90 * DAY);
    expect(plans[0]?.to).toBe(now);
    const backward = plans.filter((p) => p.direction === 'backward');
    expect(backward.length).toBeGreaterThan(0);
    const last = backward[backward.length - 1]!;
    expect(last.from).toBeGreaterThanOrEqual(since);
  });

  it('有覆盖时只补 forward 与更早的历史', async () => {
    const since = now - 365 * DAY;
    const coverage = async (): Promise<SeriesCoverage> => ({
      firstTs: now - 200 * DAY, lastTs: now - 10 * DAY, parts: 1, tailRows: 0, bytes: 0,
    });
    const plans = await planBackfill({ keys: [key('BTCUSDT')], coverage, sinceMs: since, now });
    expect(plans[0]).toMatchObject({ direction: 'forward', from: now - 10 * DAY + 1, to: now });
    expect(plans[1]?.direction).toBe('backward');
    expect(plans[1]?.to).toBe(now - 200 * DAY - 1);
  });

  it('缺省订阅是空的(读即订阅),而显式的全市场订阅仍能展开', () => {
    // 默认什么都不采:1000 条常驻序列正是把链路占满的那个旧默认值。
    expect(DEFAULT_SCOPE.subscriptions).toEqual([]);
    const all: ScopeFile = {
      version: 1,
      revision: 1,
      subscriptions: [{ venue: 'binance', marketType: 'usdm', symbols: '*', kinds: ['trade'], tf: ['5m', '1h'], since: '-90d' }],
    };
    expect(expandScope(all, () => universe).series).toHaveLength(4);
  });
});
