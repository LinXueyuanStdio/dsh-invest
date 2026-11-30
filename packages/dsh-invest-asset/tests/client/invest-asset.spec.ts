/**
 * `ctx.investAsset`:把组合读成下游可用的持仓快照，失败保持可重试形状。
 */

import { describe, expect, it, vi } from 'vitest';
import { createInvestAssetService } from '../../src/client/invest-asset.ts';
import { BODY_WIRE } from './helpers/fixtures.ts';

/** 一次成功响应。 */
function okFetch(body: unknown = BODY_WIRE) {
  return vi.fn(async () => ({ ok: true, status: 200, json: async () => body }));
}

describe('createInvestAssetService', () => {
  it('把组合与持仓折成契约,并带上调用方给的会话/工作区', async () => {
    const fetcher = okFetch();
    const service = createInvestAssetService({ fetcher });
    const result = await service.read({ sessionId: 's-1', workspace: '/work/demo' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.portfolios.map((one) => one.label)).toEqual(['Paper · Main', 'BTC 动量']);
    expect(result.portfolios[0]?.positions[0]).toEqual({
      instrumentId: 'BTC/USDT',
      qty: 0.1,
      avgPrice: 60_000,
      markPrice: 65_000,
      notional: 6_500,
      unrealizedPnl: 500,
      weight: 0.619047619,
    });
    expect(result.failures).toEqual([{ id: 'acct:broken', message: '账户快照读不到' }]);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).toBe('/dsh-invest/trading/portfolios');
    expect(init.headers['x-dsh-invest-session']).toBe('s-1');
    expect(init.headers['x-dsh-invest-workspace']).toBe('/work/demo');
  });

  it('不把组合里的执行器/现金/对账带进契约（下游只读持仓）', async () => {
    const service = createInvestAssetService({ fetcher: okFetch() });
    const result = await service.read();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.portfolios[0]).not.toHaveProperty('equity');
    expect(result.portfolios[0]).not.toHaveProperty('reconciliation');
    expect(result.portfolios[0]?.positions[0]).not.toHaveProperty('weightPct');
  });

  it('非 2xx 折成可重试结果，不抛错', async () => {
    const fetcher = vi.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({ code: 'no-runtime', message: '这个部署没有接交易运行时。' }),
    }));
    const result = await createInvestAssetService({ fetcher }).read();
    expect(result).toMatchObject({
      ok: false,
      code: 'no-runtime',
      message: '这个部署没有接交易运行时。',
      retryable: true,
    });
  });
});
