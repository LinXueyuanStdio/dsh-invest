/**
 * 内置模拟行情来源:确定性、可标注、不会把价格写进文档。
 *
 * 它不是「好看的假数据」:同一只票必须每次得到同一组数,否则排序/涨跌配色/
 * 分时方向都没法被测试钉住。
 */

import { describe, expect, it } from 'vitest';
import {
  SIMULATED_QUOTE_SOURCE_ID,
  createSimulatedQuoteSource,
} from '../../../src/host/watchlist/quotes.ts';
import { instrumentId } from '../../../src/shared/market/ids.ts';

describe('模拟行情', () => {
  const source = createSimulatedQuoteSource({ now: () => 1234 });

  it('id 带命名空间,且是 core:simulated', () => {
    expect(SIMULATED_QUOTE_SOURCE_ID).toBe('core:simulated');
    expect(source.id).toBe('core:simulated');
  });

  it('没有 label 时 code 从 instrumentId 推出,name 不伪造', async () => {
    const [quote] = await source.quote({ scope: { kind: 'global' }, instrumentIds: [instrumentId('cn:600519')] });
    expect(quote).toMatchObject({
      instrumentId: 'cn:600519',
      code: '600519',
      providerId: 'core:simulated',
      asOf: 1234,
      fetchedAt: 1234,
      stale: false,
    });
    expect(quote?.name).toBeUndefined();
    expect(quote?.market).toBeUndefined();
  });

  it('有 label 时用 label 的 code/name/market', async () => {
    const [quote] = await source.quote({
      scope: { kind: 'global' },
      instrumentIds: [instrumentId('cn:600519')],
      labels: { 'cn:600519': { code: '600519', name: '贵州茅台', market: 'SH', updatedAt: 1 } },
    });
    expect(quote).toMatchObject({ code: '600519', name: '贵州茅台', market: 'SH' });
  });

  it('数值有限且自洽:price>0、prevClose 由 pct 反推、chg=price-prevClose', async () => {
    const [quote] = await source.quote({ scope: { kind: 'global' }, instrumentIds: [instrumentId('cn:1')] });
    expect(quote).toBeDefined();
    if (quote === undefined) return;
    expect(quote.price).toBeGreaterThan(0);
    expect(quote.prevClose).toBeGreaterThan(0);
    expect(quote.chg).toBeCloseTo(quote.price - quote.prevClose, 1);
    expect(Math.abs(quote.pct)).toBeLessThanOrEqual(5);
    expect(quote.amount).toBeGreaterThan(0);
    expect(quote.turnover).toBeGreaterThanOrEqual(0);
    expect(quote.vr).toBeGreaterThanOrEqual(0);
  });

  it('分时 48 点,最后一点等于当前价', async () => {
    const [quote] = await source.quote({ scope: { kind: 'global' }, instrumentIds: [instrumentId('cn:2')] });
    expect(quote?.spark).toHaveLength(48);
    expect(quote?.spark?.at(-1)).toBe(quote?.price);
    for (const point of quote?.spark ?? []) expect(point).toBeGreaterThan(0);
  });

  it('同一只票的行情确定(除了时间戳)', async () => {
    const ids = [instrumentId('cn:3'), instrumentId('cn:4')];
    const first = await source.quote({ scope: { kind: 'global' }, instrumentIds: ids });
    const second = await source.quote({ scope: { kind: 'global' }, instrumentIds: ids });
    expect(second.map((quote) => ({ ...quote, asOf: 0, fetchedAt: 0 })))
      .toEqual(first.map((quote) => ({ ...quote, asOf: 0, fetchedAt: 0 })));
  });

  it('批量:按输入顺序一票一条', async () => {
    const ids = [instrumentId('cn:5'), instrumentId('cn:6'), instrumentId('cn:7')];
    const quotes = await source.quote({ scope: { kind: 'global' }, instrumentIds: ids });
    expect(quotes.map((quote) => quote.instrumentId)).toEqual(ids);
  });

  it('没有传 now 时用当前时间', async () => {
    const before = Date.now();
    const [quote] = await createSimulatedQuoteSource().quote({ scope: { kind: 'global' }, instrumentIds: [instrumentId('cn:8')] });
    expect(quote?.fetchedAt).toBeGreaterThanOrEqual(before);
  });
});
