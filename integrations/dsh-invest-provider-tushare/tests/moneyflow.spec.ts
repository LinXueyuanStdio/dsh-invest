/**
 * 东财口径资金流：按交易日全市场取一次，切成流入 / 流出两段。
 *
 * @module tests/moneyflow
 */

import { describe, expect, it } from 'vitest';
import type { DatasetReadContext } from 'dsh-invest';
import { createTushareClient } from '../src/host/http.ts';
import { createMoneyflowDataset } from '../src/host/moneyflow.ts';
import { okEnvelope, routedPort } from './helpers.ts';

/** 读一次。 */
async function read(params: Record<string, unknown>, port: ReturnType<typeof routedPort>): Promise<unknown> {
  const dataset = createMoneyflowDataset({
    client: createTushareClient({}),
    environment: () => ({ TUSHARE_TOKEN: 'test-token-not-real' }),
    now: () => Date.UTC(2026, 9, 22, 4),
  });
  const ctx: DatasetReadContext = { params, port, signal: new AbortController().signal };
  return await dataset.read(ctx);
}

const FIELDS = ['ts_code', 'name', 'pct_change', 'net_amount', 'net_amount_rate'];

describe('tushare:moneyflow-dc', () => {
  it('按净额切两个方向，字段折成首页形状', async () => {
    const port = routedPort({
      moneyflow_dc: okEnvelope(FIELDS, [
        ['000001.SZ', '平安银行', -1.2, -8.8e7, -6.1],
        ['600519.SH', '贵州茅台', 3.1, 1.2e8, 9.4],
        ['300750.SZ', '宁德时代', 0.8, 3.2e7, 2.2],
      ]),
    });
    const payload = await read({ limit: 2 }, port) as {
      rows: Array<Record<string, unknown>>;
      netOutflow: Array<Record<string, unknown>>;
    };
    expect(payload.rows).toEqual([
      { ticker: '600519', name: '贵州茅台', mainNet: 120000000, mainPct: 9.4, changePct: 3.1 },
      { ticker: '300750', name: '宁德时代', mainNet: 32000000, mainPct: 2.2, changePct: 0.8 },
    ]);
    expect(payload.netOutflow).toEqual([
      { ticker: '000001', name: '平安银行', mainNet: -88000000, mainPct: -6.1, changePct: -1.2 },
    ]);
  });

  it('缺名称或缺净额的行丢掉', async () => {
    const port = routedPort({
      moneyflow_dc: okEnvelope(FIELDS, [
        ['600519.SH', '', 3.1, 1.2e8, 9.4],
        ['300750.SZ', '宁德时代', 0.8, null, 2.2],
      ]),
    });
    const payload = await read({}, port) as { rows: unknown[]; netOutflow: unknown[] };
    expect(payload.rows).toEqual([]);
    expect(payload.netOutflow).toEqual([]);
  });
});
