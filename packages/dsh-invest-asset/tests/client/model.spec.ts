/**
 * 资产页的纯模型:汇总、筛选、持仓行与对账残差。
 */

import { describe, expect, it } from 'vitest';
import {
  compositionOf,
  concentrationOf,
  positionRowsOf,
  preferredSliceOf,
  reconciliationIssuesOf,
  reconciliationRowsOf,
  sliceViews,
  totalsOf,
  visiblePositionRows,
} from '../../src/client/model.ts';
import { createAssetApi, type AssetPortfolio } from '../../src/client/api.ts';
import { ACCOUNT_WIRE, BODY_WIRE } from './helpers/fixtures.ts';

/** 用真实响应解析出模型对象,而不是手写第二份形状(避免夹具漂移)。 */
async function parsed(): Promise<readonly AssetPortfolio[]> {
  const api = createAssetApi({
    fetcher: async () => ({ ok: true, status: 200, json: async () => BODY_WIRE }),
  });
  const result = await api.read();
  if (!result.ok) throw new Error('夹具应当解析成功');
  return result.portfolios;
}

describe('sliceViews / totalsOf', () => {
  it('按切片维度过滤,账户与策略不混在一起', async () => {
    const views = await parsed();
    expect(sliceViews(views, 'account').map((view) => view.id)).toEqual(['acct:paper-main']);
    expect(sliceViews(views, 'strategy').map((view) => view.id)).toEqual(['strat:btc-momentum']);
  });

  it('账户汇总含权益/现金/敞口/盈亏;现金与权益只来自账户切片', async () => {
    const views = await parsed();
    expect(totalsOf(views, 'account')).toEqual({
      count: 1,
      positions: 2,
      equity: 10_500,
      cash: 500,
      net: 3_700,
      gross: 9_300,
      realizedPnl: 120,
      unrealizedPnl: 700,
    });
  });

  it('策略汇总没有权益/现金,敞口与盈亏照算', async () => {
    const views = await parsed();
    expect(totalsOf(views, 'strategy')).toEqual({
      count: 1,
      positions: 1,
      net: 1_100,
      gross: 1_100,
      realizedPnl: 30,
      unrealizedPnl: 100,
    });
  });

  it('空集合给出 count 0 且不编造权益/现金', () => {
    expect(totalsOf([], 'account')).toEqual({
      count: 0,
      positions: 0,
      net: 0,
      gross: 0,
      realizedPnl: 0,
      unrealizedPnl: 0,
    });
  });

  it('一个切片缺权益时不被当成 0,汇总仍取有值的那些', async () => {
    const views = await parsed();
    const withoutEquity: AssetPortfolio[] = [
      { ...views[0]!, equity: undefined },
      { ...views[0]!, id: 'acct:other', equity: 500 },
    ];
    expect(totalsOf(withoutEquity, 'account').equity).toBe(500);
  });
});

describe('positionRowsOf', () => {
  it('按市值绝对值排序;空头方向/权重保留符号', async () => {
    const view = (await parsed())[0]!;
    const rows = positionRowsOf(view);
    expect(rows.map((row) => row.instrumentId)).toEqual(['BTC/USDT', 'ETH/USDT']);
    expect(rows[0]?.side).toBe('long');
    expect(rows[1]?.side).toBe('short');
    expect(rows[1]?.weight).toBeCloseTo(-0.266666667, 6);
  });

  it('盈亏率按成本绝对值算,成本为 0 时不编造百分比', async () => {
    const view = (await parsed())[0]!;
    const rows = positionRowsOf(view);
    expect(rows[0]?.pnlPct).toBeCloseTo(8.333333333, 6);
    expect(rows[1]?.pnlPct).toBeCloseTo(6.666666667, 6);
    const zeroCost = positionRowsOf({
      ...view,
      positions: [{ ...view.positions[0]!, avgPrice: 0 }],
    });
    expect(zeroCost[0]?.pnlPct).toBeUndefined();
  });
});

describe('reconciliationIssuesOf', () => {
  it('只保留有差额的行,按差额绝对值降序', async () => {
    const view = (await parsed())[0]!;
    const issues = reconciliationIssuesOf({
      ...view,
      reconciliation: [
        { instrumentId: 'A', oursQty: 1, venueQty: 1, diffQty: 0 },
        { instrumentId: 'B', oursQty: 5, venueQty: 4, diffQty: -1 },
        { instrumentId: 'C', oursQty: 0, venueQty: 2, diffQty: 2 },
      ],
    });
    expect(issues.map((row) => row.instrumentId)).toEqual(['C', 'B']);
  });

  it('没有对账数据时给空数组', async () => {
    const view = (await parsed())[1]!;
    expect(reconciliationIssuesOf(view)).toEqual([]);
  });
});

describe('compositionOf / concentrationOf', () => {
  it('多空构成按毛敞口,空头取绝对值', async () => {
    const views = await parsed();
    const composition = compositionOf(sliceViews(views, 'account'));
    expect(composition.gross).toBe(9_300);
    expect(composition.longPct).toBeCloseTo(6_500 / 9_300, 6);
    expect(composition.shortPct).toBeCloseTo(2_800 / 9_300, 6);
  });

  it('没有持仓时不编造比例', () => {
    expect(compositionOf([])).toEqual({ gross: 0, longPct: 0, shortPct: 0 });
  });

  it('集中度按同一标的合并后取绝对值最大,分母由调用方给', async () => {
    const views = await parsed();
    const concentration = concentrationOf(sliceViews(views, 'account'), 10_500);
    expect(concentration?.instrumentId).toBe('BTC/USDT');
    expect(concentration?.share).toBeCloseTo(6_500 / 10_500, 6);
    expect(concentrationOf(sliceViews(views, 'account'), undefined)).toBeUndefined();
    expect(concentrationOf([], 10_500)).toBeUndefined();
  });
});

describe('preferredSliceOf / reconciliationRowsOf', () => {
  it('偏好那一侧没有组合时落到另一侧', async () => {
    const views = await parsed();
    expect(preferredSliceOf(views, 'account')).toBe('account');
    expect(preferredSliceOf(views, 'strategy')).toBe('strategy');
    expect(preferredSliceOf(sliceViews(views, 'strategy'), 'account')).toBe('strategy');
    expect(preferredSliceOf([], 'account')).toBe('account');
  });

  it('页级对账行带上组合名,只收账户切片', async () => {
    const views = await parsed();
    const rows = reconciliationRowsOf(views);
    expect(rows.map((row) => row.instrumentId)).toEqual(['ETH/USDT']);
    expect(rows[0]?.portfolioLabel).toBe('Paper · Main');
  });
});


describe('visiblePositionRows', () => {
  /** 敞口序与盈亏序刻意不同;另带一个平仓行验证筛选边界。 */
  const view: AssetPortfolio = {
    ...ACCOUNT_WIRE,
    positions: [
      { instrumentId: 'AAA', qty: 1, avgPrice: 3_000, markPrice: 3_000, notional: 3_000, unrealizedPnl: -100, weight: 0.3 },
      { instrumentId: 'BBB', qty: -1, avgPrice: 2_000, markPrice: 2_000, notional: -2_000, unrealizedPnl: 900, weight: -0.2 },
      { instrumentId: 'CCC', qty: 1, avgPrice: 1_000, markPrice: 1_000, notional: 1_000, unrealizedPnl: 50, weight: 0.1 },
      { instrumentId: 'DDD', qty: 0, avgPrice: 500, markPrice: 500, notional: 0, unrealizedPnl: 0, weight: 0 },
    ],
    exposure: { net: 2_000, gross: 6_000 },
    realizedPnl: 0,
    unrealizedPnl: 850,
  };
  const ids = (sort: 'exposure' | 'pnl', side: 'all' | 'long' | 'short' = 'all'): string[] =>
    visiblePositionRows(view, sort, side).map((row) => row.instrumentId);

  it('默认按敞口降序', () => {
    expect(ids('exposure')).toEqual(['AAA', 'BBB', 'CCC', 'DDD']);
  });

  it('按盈亏降序;并列时按敞口、再按标的', () => {
    expect(ids('pnl')).toEqual(['BBB', 'CCC', 'DDD', 'AAA']);
    const tie: AssetPortfolio = {
      ...view,
      positions: [
        { instrumentId: 'X', qty: 1, avgPrice: 100, markPrice: 100, notional: 100, unrealizedPnl: 10, weight: 0 },
        { instrumentId: 'Y', qty: 1, avgPrice: 100, markPrice: 100, notional: 200, unrealizedPnl: 10, weight: 0 },
      ],
    };
    expect(visiblePositionRows(tie, 'pnl', 'all').map((row) => row.instrumentId)).toEqual(['Y', 'X']);
  });

  it('多/空筛选只留对应方向;平仓与排序无关', () => {
    expect(ids('exposure', 'long')).toEqual(['AAA', 'CCC']);
    expect(ids('exposure', 'short')).toEqual(['BBB']);
    expect(ids('pnl', 'long')).toEqual(['CCC', 'AAA']);
    expect(ids('pnl', 'short')).toEqual(['BBB']);
  });
});
