/** 在注册的 read 上检验错误边界；正常响应使用各接口的协议样本。 */
import { describe, expect, it, vi } from 'vitest';
import type { DatasetReadContext } from 'dsh-invest';
import { sinaDatasets } from '../src/host/datasets.ts';
import { homeSourceDatasets } from '../src/host/home-sources.ts';

type Params = DatasetReadContext['params'];

interface Contract {
  readonly id: string;
  readonly params?: Params;
  readonly invalid?: Params;
  readonly empty: unknown;
  readonly expected?: 'not-covered' | Record<string, unknown>;
}

const datasets = [...sinaDatasets(), ...homeSourceDatasets()];
// 固定快照和全市场榜单不应为空，空响应与全坏行都不能写成有效快照。
const contracts: Contract[] = [
  ...['global', 'hk', 'us', 'world-indices', 'futures', 'metals', 'futures-movers']
    .map((id) => ({ id, empty: '' })),
  ...['a-share-movers', 'convertibles', 'etf-quotes', 'a-share-inflow', 'a-share-outflow',
    'a-share-losers', 'a-share-rankings', 'hk-gainers', 'hk-losers', 'hk-movers']
    .map((id) => ({ id, empty: [] })),
  ...['sector-boards', 'concept-boards', 'hotspots']
    .map((id) => ({ id, empty: 'var S_Finance_bankuai = {};' })),
  { id: 'cross-asset', params: { asset: 'wti' }, invalid: { asset: 'bad' }, empty: '' },
  {
    id: 'adjust-factor', params: { ticker: '600519' }, invalid: { ticker: 'bad' },
    empty: 'var sh600519qfq = {"data":[]};', expected: 'not-covered',
  },
  {
    id: 'index-constituents', params: { index: '000300' }, invalid: { index: 'bad' },
    empty: [], expected: 'not-covered',
  },
  {
    id: 'board-members', params: { board: 'gn_TOPCon' }, invalid: { board: 'bad' },
    empty: [], expected: 'not-covered',
  },
  {
    id: 'option-chain', params: { underlying: '510050' }, invalid: { underlying: '510050', month: '2026/12' },
    empty: { result: { data: { contractMonth: [] } } }, expected: 'not-covered',
  },
  { id: 'lockup', empty: '<table id="dataTable"></table>', expected: { count: 0, rows: [] } },
  { id: 'news-roll', empty: { result: { data: [] } }, expected: { items: [] } },
];

it('每个新浪 dataset 都有对应的离线契约样本', () => {
  expect(contracts.map(({ id }) => `sina:${id}`).sort()).toEqual(datasets.map(({ id }) => id).sort());
});

describe.each(contracts)('sina:$id', ({ id, params = {}, invalid = { limit: 0 }, empty, expected }) => {
  const dataset = datasets.find((one) => one.id === `sina:${id}`)!;

  function sample(body: unknown, args = params) {
    const fetchJson = vi.fn(async (_url: string, init?: { binary?: boolean }) => {
      if (id === 'index-constituents' && Array.isArray(body) && init?.binary) {
        return { status: 404, body: undefined };
      }
      const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : Uint8Array.of(1, 2, 3);
      return { status: 200, body, bytes };
    });
    return {
      result: dataset.read({ params: args, signal: new AbortController().signal, port: { fetchJson } }),
      fetchJson,
    };
  }

  it('参数错误零出站', async () => {
    const { result, fetchJson } = sample(empty, invalid);
    await expect(result).rejects.toMatchObject({ code: 'bad-args' });
    expect(fetchJson).not.toHaveBeenCalled();
  });

  it('按接口语义处理空响应', async () => {
    const { result } = sample(empty);
    if (typeof expected === 'object') await expect(result).resolves.toMatchObject(expected);
    else await expect(result).rejects.toMatchObject({ code: expected ?? 'upstream-error' });
  });

  it('HTTP 200 的无关对象或损坏字节为 upstream-error', async () => {
    await expect(sample({ unexpected: true }).result).rejects.toMatchObject({ code: 'upstream-error' });
  });
});
