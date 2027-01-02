import { describe, expect, it } from 'vitest';
import type { DatasetProvider, EgressPort } from 'dsh-invest';
import { boardQuoteDataset, boardQuoteFacet } from '../src/host/board-quote.ts';
import { sinaDatasets } from '../src/host/datasets.ts';
import { SINA_BOARD_MEMBERS_DATASET, SINA_CONCEPT_BOARDS_URL } from '../src/shared/datasets.ts';

const members = sinaDatasets().find(source => source.id === SINA_BOARD_MEMBERS_DATASET)!;
function read(provider: DatasetProvider, board: string, port: EgressPort) {
  return provider.read({ params: { board }, port, signal: new AbortController().signal });
}

describe('新浪板块', () => {
  it('保留概念代码的大小写，按证券代码去重，忽略代码冲突行', async () => {
    const result = await read(members, 'gn_TOPCon', {
      async fetchJson(url) {
        expect(new URL(url).searchParams.get('node')).toBe('gn_TOPCon');
        return { status: 200, body: [
          { symbol: 'sh600000', name: '浦发银行' },
          { symbol: 'sh600000', code: '600000', name: '浦发银行' },
          { symbol: 'sz000001', code: '000002', name: '冲突' },
          { symbol: 'sz000001', code: '000001', name: '平安银行' },
        ] };
      },
    });
    expect(result).toEqual({ board: 'gn_TOPCon', rows: [
      { code: '600000', name: '浦发银行', market: 1 },
      { code: '000001', name: '平安银行', market: 0 },
    ] });
  });

  it('拒绝其他源和无效参数，不出站', async () => {
    const urls: string[] = [];
    for (const provider of [members, boardQuoteDataset()]) {
      for (const code of ['BK0475', 'gn_foo&num=1', 'new_', 'sh000001']) {
        await expect(read(provider, code, {
          async fetchJson(url) { urls.push(url); return { status: 200, body: [] }; },
        })).rejects.toMatchObject({ code: 'bad-args' });
      }
    }
    expect(urls).toEqual([]);
  });

  it('区分限速、空名单和协议异常', async () => {
    for (const [status, body, code] of [
      [429, [], 'rate-limited'], [200, [], 'not-covered'], [200, [{}], 'upstream-error'],
    ] as const) {
      await expect(read(members, 'new_dzxx', {
        async fetchJson() { return { status, body }; },
      })).rejects.toMatchObject({ code });
    }
  });

  it('报价按板块分组批量读取，行业请求失败不影响概念报价', async () => {
    const bytes = new TextEncoder().encode('var x={"gn_TOPCon":"gn_TOPCon,TOPCon,12,12.33,0.5,4,123,5000,sz000001,6,20,3,Leader"};');
    const port: EgressPort = { async fetchJson(url) {
      return { status: url === SINA_CONCEPT_BOARDS_URL ? 200 : 429, bytes, body: undefined };
    } };
    await expect(read(boardQuoteDataset(), 'gn_TOPCon', port)).resolves.toMatchObject({
      code: 'gn_TOPCon', price: 12.33, changePct: 4, amount: 5000, leaderTicker: '000001', leaderPct: 6,
    });
    await expect(read(boardQuoteDataset(), 'gn_topcon', port)).rejects.toMatchObject({ code: 'not-covered' });
    const targets = ['gn_TOPCon', 'new_dzxx', 'gn_missing'].map(ticker => ({ venue: 'sina.board', ticker }));
    const batch = await boardQuoteFacet().quote(targets, port);
    expect(batch.rows).toMatchObject([{ ticker: 'gn_TOPCon', price: 12.33, pct: 4, amount: 5000 }]);
    expect(batch.missing).toEqual(targets.slice(1));
  });
});
