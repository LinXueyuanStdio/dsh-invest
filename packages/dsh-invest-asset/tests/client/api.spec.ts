/**
 * `/dsh-invest/trading/portfolios` 的 wire 层:请求头、形状收窄与失败结果。
 */

import { describe, expect, it, vi } from 'vitest';
import { createAssetApi } from '../../src/client/api.ts';
import { BODY_WIRE } from './helpers/fixtures.ts';

/** 一次成功响应。 */
function okFetch(body: unknown = BODY_WIRE) {
  return vi.fn(async () => ({ ok: true, status: 200, json: async () => body }));
}

describe('请求与成功结果', () => {
  it('读组合、带会话与工作区头,不把凭据放进请求', async () => {
    const fetcher = okFetch();
    const api = createAssetApi({
      fetcher,
      sessionId: () => 'session-1',
      workspace: () => '/work/demo',
    });
    const result = await api.read();
    expect(result.ok).toBe(true);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).toBe('/dsh-invest/trading/portfolios');
    expect(init.headers['x-dsh-invest-session']).toBe('session-1');
    expect(init.headers['x-dsh-invest-workspace']).toBe('/work/demo');
    expect(init.headers['accept']).toBe('application/json');
    expect(init.headers['authorization']).toBeUndefined();
  });

  it('工作区含中文时按 enc: 编码,不把非 ISO-8859-1 值塞进请求头', async () => {
    const fetcher = okFetch();
    const workspace = '/Users/张三/项目';
    await createAssetApi({ fetcher, workspace: () => workspace }).read();
    const [, init] = fetcher.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(init.headers['x-dsh-invest-workspace']).toBe(`enc:${encodeURIComponent(workspace)}`);
  });

  it('没有会话/工作区时不写空头', async () => {
    const fetcher = okFetch();
    await createAssetApi({ fetcher }).read();
    const [, init] = fetcher.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(init.headers['x-dsh-invest-session']).toBeUndefined();
    expect(init.headers['x-dsh-invest-workspace']).toBeUndefined();
  });

  it('账户切片保留现金/权益/对账;策略切片不凭空补现金', async () => {
    const result = await createAssetApi({ fetcher: okFetch() }).read();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const account = result.portfolios.find((view) => view.id === 'acct:paper-main');
    const strategy = result.portfolios.find((view) => view.id === 'strat:btc-momentum');
    expect(account).toMatchObject({ cash: 500, equity: 10_500, realizedPnl: 120, unrealizedPnl: 700 });
    expect(account?.reconciliation).toHaveLength(2);
    expect(strategy).not.toHaveProperty('cash');
    expect(strategy).not.toHaveProperty('equity');
    expect(result.failures).toEqual([{ id: 'acct:broken', message: '账户快照读不到' }]);
  });

  it('账户切片的执行器身份被收窄;策略切片不认这一个字段', async () => {
    const executor = {
      executorId: 'live:binance:linear-usdt',
      pluginId: 'binance',
      kind: 'perp',
      venue: 'binance',
      mode: 'live',
      marketType: 'linear-usdt',
      currency: 'USDT',
    };
    const result = await createAssetApi({
      fetcher: okFetch({
        portfolios: [
          { ...BODY_WIRE.portfolios[0], executor },
          { ...BODY_WIRE.portfolios[1], executor },
          { ...BODY_WIRE.portfolios[0], id: 'acct:bad-identity', executor: { executorId: 'x' } },
        ],
        failures: [],
      }),
    }).read();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.portfolios.find((view) => view.id === 'acct:paper-main')?.executor).toEqual(executor);
    expect(result.portfolios.find((view) => view.id === 'strat:btc-momentum')).not.toHaveProperty('executor');
    expect(result.portfolios.find((view) => view.id === 'acct:bad-identity')?.executor).toBeUndefined();
  });
});

describe('失败结果', () => {
  it('网络异常折成可重试的 network', async () => {
    const result = await createAssetApi({
      fetcher: async () => { throw new Error('ECONNREFUSED'); },
    }).read();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('network');
    expect(result.retryable).toBe(true);
    expect(result.message).toContain('ECONNREFUSED');
  });

  it('503 保留宿主失败码与说明,并标成可重试', async () => {
    const result = await createAssetApi({
      fetcher: async () => ({
        ok: false,
        status: 503,
        json: async () => ({ code: 'not-implemented', message: '这个部署没有接交易运行时。' }),
      }),
    }).read();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('not-implemented');
    expect(result.message).toBe('这个部署没有接交易运行时。');
    expect(result.retryable).toBe(true);
  });

  it('4xx 不诱导无意义的重试', async () => {
    const result = await createAssetApi({
      fetcher: async () => ({ ok: false, status: 400, json: async () => ({ code: 'bad-args' }) }),
    }).read();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('bad-args');
    expect(result.retryable).toBe(false);
  });

  it('顶层形状不符时不把半个响应画出来', async () => {
    for (const body of [{}, { portfolios: 'nope' }, null]) {
      const result = await createAssetApi({ fetcher: okFetch(body) }).read();
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.code).toBe('shape');
    }
  });

  it('坏切片被丢掉并记成 failure,好切片照常显示', async () => {
    const result = await createAssetApi({
      fetcher: okFetch({
        portfolios: [
          BODY_WIRE.portfolios[0],
          { id: 'acct:bad', label: 'Bad', scope: { kind: 'account' }, positions: [] },
        ],
        failures: [],
      }),
    }).read();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.portfolios.map((view) => view.id)).toEqual(['acct:paper-main']);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.id).toBe('acct:bad');
  });

  it('坏持仓行被丢掉,同一组合的其它行还在', async () => {
    const account = BODY_WIRE.portfolios[0];
    const result = await createAssetApi({
      fetcher: okFetch({
        portfolios: [{
          ...account,
          positions: [account.positions[0], { instrumentId: 'BAD', qty: 'x' }],
        }],
        failures: [],
      }),
    }).read();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.portfolios[0]?.positions.map((row) => row.instrumentId)).toEqual(['BTC/USDT']);
  });

  it('缺敞口时从持仓行求和(敞口的定义就是这些行)', async () => {
    const account = BODY_WIRE.portfolios[0];
    const result = await createAssetApi({
      fetcher: okFetch({
        portfolios: [{ ...account, exposure: undefined }],
        failures: [],
      }),
    }).read();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.portfolios[0]?.exposure).toEqual({ net: 3_700, gross: 9_300 });
  });
});
