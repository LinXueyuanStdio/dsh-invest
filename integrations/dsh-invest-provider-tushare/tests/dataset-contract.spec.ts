import { describe, expect, it } from 'vitest';
import { createBoardFlow } from '../src/host/board-flow.ts';
import { createBreadthDataset, createHeatDataset } from '../src/host/breadth.ts';
import { tushareDatasets } from '../src/host/datasets.ts';
import { createTushareClient } from '../src/host/http.ts';
import { createLimitPools } from '../src/host/limit-pools.ts';
import { emptyEnvelope, okEnvelope, portOf } from './helpers.ts';

function providers(configured = true) {
  const opts = {
    client: createTushareClient({ now: () => 0 }),
    environment: () => configured ? { TUSHARE_TOKEN: 'demo' } : {},
  };
  return [...tushareDatasets(opts), createBoardFlow(opts), createBreadthDataset(opts),
    createHeatDataset(opts), createLimitPools(opts)];
}

// id、上游 API、代表列、单元格、是否按个股查询。其余日表不给日期会回退 14 天。
const tables = [
  ['daily-basic', 'daily_basic', 'pe', 13, true],
  ['financials', 'income', 'revenue', 1000, true],
  ['fina-indicator', 'fina_indicator', 'roe', 4, true],
  ['moneyflow', 'moneyflow', 'net_mf_amount', 10, true],
  ['top-list', 'top_list', 'net_amount', 2, false],
  ['holder-number', 'stk_holdernumber', 'holder_num', 6, true],
  ['dividend', 'dividend', 'cash_div', 2, true],
  ['margin', 'margin', 'rzye', 5, false],
  ['margin-detail', 'margin_detail', 'rzye', 3, false],
  ['limit-list', 'limit_list_d', 'limit_times', 1, false],
  ['stk-limit', 'stk_limit', 'up_limit', 2, false],
  ['share-float', 'share_float', 'float_share', 3, true],
  ['block-trade', 'block_trade', 'price', 5, false],
  ['holder-trade', 'stk_holdertrade', 'change_vol', 5, true],
  ['suspend', 'suspend_d', 'suspend_type', 'S', false],
  ['trade-calendar', 'trade_cal', 'is_open', '1', false],
  ['top-inst', 'top_inst', 'buy', 2, false],
  ['cyq', 'cyq_perf', 'winner_rate', 4, true],
] as const;
const aggregates = [
  ['index-valuation', { index: '000300' }, 1],
  ['board-flow', { boardType: 'industry', period: 'today' }, 14],
  ['market-breadth', {}, 14],
  ['a-share-heat', {}, 15],
  ['limit-pools', {}, 14],
] as const;

function dataset(id: string, configured = true) {
  const found = providers(configured).find(provider => provider.id === 'tushare:' + id);
  if (!found) throw new Error(id);
  return found;
}
const signal = new AbortController().signal;
it('每个注册项都有一份独立夹具', () => {
  expect(providers().map(p => p.id).sort()).toEqual([...tables, ...aggregates].map(([id]) => 'tushare:' + id).sort());
});

describe.each(tables)('%s', (id, api, field, value, byTicker) => {
  const params = byTicker ? { ticker: '600519' } : {};
  it('按指定 API 请求，保持列名与单元格，合法空表有界回退', async () => {
    const p = dataset(id);
    const port = portOf(() => okEnvelope([field], [[value]]));
    await expect(p.read({ port, signal, params })).resolves.toMatchObject({ api, fields: [field], rows: [{ [field]: value }] });
    expect(port.calls).toMatchObject([{ api, hasToken: true, method: 'POST' }]);
    if (byTicker) expect(port.calls[0]?.params.ts_code).toBe('600519.SH');
    const empty = portOf(() => okEnvelope([field], []));
    await expect(p.read({ port: empty, signal, params })).resolves.toMatchObject({ rows: [] });
    expect(empty.calls).toHaveLength(byTicker || id === 'trade-calendar' ? 1 : 14);
  });
  it('无效参数不出站', async () => {
    const port = portOf(emptyEnvelope);
    const invalid = id === 'trade-calendar' ? { exchange: 'bad' } : { ...params, limit: 0 };
    await expect(dataset(id).read({ port, signal, params: invalid })).rejects.toMatchObject({ code: 'bad-args' });
    expect(port.calls).toHaveLength(0);
  });
});

describe.each(aggregates)('%s', (id, params, count) => {
  it('窗口内完全没有数据时明确返回未覆盖', async () => {
    const port = portOf(emptyEnvelope);
    await expect(dataset(id).read({ params, port, signal })).rejects.toMatchObject({ code: 'not-covered' });
    expect(port.calls).toHaveLength(count);
  });
});

for (const [id, params] of [
  ...tables.map(([name, , , , byTicker]) => [name, byTicker ? { ticker: '600519' } : {}] as const),
  ...aggregates,
]) {
  it(id + ' 未配置不出站，已配置拒绝畸形行并保留限流分类', async () => {
    const port = portOf(() => okEnvelope(['a', 'b'], [[1]]));
    await expect(dataset(id, false).read({ params, port, signal })).rejects.toMatchObject({ code: 'unconfigured' });
    expect(port.calls).toHaveLength(0);
    const provider = dataset(id);
    await expect(provider.read({ params, port, signal })).rejects.toMatchObject({ code: 'upstream-error' });
    const denied = portOf(() => ({ status: 401, body: null }));
    expect(await provider.read({ params, port: denied, signal }).catch(e => provider.classifyError?.(e)))
      .toBe('unconfigured');
    const limited = portOf(() => ({ status: 429, body: null }));
    await expect(provider.read({ params, port: limited, signal })).rejects.toMatchObject({ code: 'rate-limited' });
    expect(limited.calls.length).toBeGreaterThan(0);
  });
}

it('逐日回退逐次计费，与其他日表共享 50 次/分钟额度', async () => {
  const all = providers();
  const port = portOf(emptyEnvelope);
  for (const id of ['top-list', 'margin', 'limit-list']) {
    const p = all.find(one => one.id === 'tushare:' + id)!;
    await p.read({ params: {}, port, signal });
  }
  expect(port.calls).toHaveLength(42);
  const last = all.find(one => one.id === 'tushare:top-inst')!;
  await expect(last.read({ params: {}, port, signal })).rejects.toMatchObject({ code: 'rate-limited' });
  expect(port.calls).toHaveLength(50);
});
it('取消后不再向前回退', async () => {
  const controller = new AbortController();
  const port = portOf(() => {
    controller.abort();
    return emptyEnvelope();
  });
  await expect(dataset('top-list').read({ params: {}, port, signal: controller.signal })).rejects.toThrow();
  expect(port.calls).toHaveLength(1);
});
it.each([
  ['index-valuation', { index: 'bad' }, 'bad-args'],
  ['board-flow', { boardType: 'bad', period: 'today' }, 'not-covered'],
] as const)('%s 无效查询不出站', async (id, params, code) => {
  const port = portOf(emptyEnvelope);
  await expect(dataset(id).read({ params, port, signal })).rejects.toMatchObject({ code });
  expect(port.calls).toHaveLength(0);
});
it('业务错误不能回显 Token', async () => {
  const port = portOf(() => ({ status: 200, body: { code: 2002, msg: 'invalid token demo' } }));
  await expect(dataset('top-list').read({ params: {}, port, signal }))
    .rejects.toMatchObject({ message: expect.not.stringContaining('demo') });
});
it('重名列不能静默覆盖', async () => {
  const port = portOf(() => okEnvelope(['pe', 'pe'], [[1, 2]]));
  await expect(dataset('daily-basic').read({ params: { ticker: '600519' }, port, signal }))
    .rejects.toMatchObject({ code: 'upstream-error' });
});
