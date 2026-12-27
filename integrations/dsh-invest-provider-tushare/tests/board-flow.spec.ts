import { expect, it } from 'vitest';
import { createBoardFlow, supportsBoardFlow } from '../src/host/board-flow.ts';
import { okEnvelope, routedPort } from './helpers.ts';

it('只参与当日行业、概念、地域选源，不把当日数据投给多日请求', () => {
  for (const boardType of ['industry', 'concept', 'region']) {
    expect(supportsBoardFlow({ params: { boardType, period: 'today', limit: 48 } })).toBe(true);
    expect(supportsBoardFlow({ params: { boardType, period: '10d' } })).toBe(false);
  }
});

it('按主力净额筛选同日同类板块，保留零值、负值及原始单位', async () => {
  const port = routedPort({ moneyflow_ind_dc: okEnvelope(
    ['trade_date', 'content_type', 'ts_code', 'name', 'pct_change', 'net_amount', 'net_amount_rate'], [
      ['20261225', '行业', 'BK0001.DC', 'A', 1, -80, -1.2],
      ['20261225', '行业', 'BK0002.DC', 'B', 0, 56, 0],
      ['20261225', '概念', 'BK0003.DC', 'C', 2, 200, 4],
      ['20261224', '行业', 'BK0001.DC', 'A', 2, 210, 3],
    ],
  ) });
  const dataset = createBoardFlow({ environment: () => ({ TUSHARE_TOKEN: 'fixture' }) });
  const params = { boardType: 'industry', period: 'today', limit: 2 };
  expect(await dataset.read({ params, port, signal: new AbortController().signal })).toEqual({
    boardType: 'industry', period: 'today', tradeDate: '2026-12-25', rows: [
      { code: 'BK0002', name: 'B', changePct: 0, mainNet: 56, mainPct: 0 },
      { code: 'BK0001', name: 'A', changePct: 1, mainNet: -80, mainPct: -1.2 },
    ],
  });
});
