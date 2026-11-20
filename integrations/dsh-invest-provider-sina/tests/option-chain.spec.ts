/**
 * 新浪 ETF 期权链：月份、合约清单、T 报价。
 */

import { describe, expect, it } from 'vitest';
import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import { sinaDatasets } from '../src/host/datasets.ts';
import { SINA_OPTION_CHAIN_DATASET } from '../src/shared/datasets.ts';

function provider(): DatasetProvider {
  const found = sinaDatasets().find((one) => one.id === SINA_OPTION_CHAIN_DATASET);
  if (found === undefined) throw new Error('没有 option-chain');
  return found;
}

function quoteFields(name: string, strike: number): string {
  const fields = Array.from({ length: 43 }, () => '0');
  fields[2] = '0.1901';
  fields[5] = '1006';
  fields[6] = '-18.20';
  fields[7] = String(strike);
  fields[37] = name;
  fields[41] = '220';
  return `var hq_str_CON_OP_X="${fields.join(',')}";`;
}

function fakePort(): EgressPort {
  return {
    async fetchJson(url: string) {
      if (url.includes('getStockName')) {
        return { status: 200, body: { result: { data: { contractMonth: ['2026-11', '2026-12'] } } } };
      }
      if (url.includes('OP_UP_')) {
        const text = 'var hq_str_OP_UP_5100502611="CON_OP_1,CON_OP_2,";' + String.fromCharCode(10)
          + 'var hq_str_OP_DOWN_5100502611="CON_OP_3,CON_OP_4,";';
        return { status: 200, body: undefined, bytes: new TextEncoder().encode(text) };
      }
      if (url.includes('CON_OP_1')) return { status: 200, body: undefined, bytes: new TextEncoder().encode(quoteFields('CALL-2650', 2.65)) };
      if (url.includes('CON_OP_2')) return { status: 200, body: undefined, bytes: new TextEncoder().encode(quoteFields('CALL-2700', 2.7)) };
      if (url.includes('CON_OP_3')) return { status: 200, body: undefined, bytes: new TextEncoder().encode(quoteFields('PUT-2650', 2.65)) };
      return { status: 200, body: undefined, bytes: new TextEncoder().encode(quoteFields('PUT-2700', 2.7)) };
    },
  };
}

function read(params: Record<string, unknown>): Promise<unknown> {
  const ctx: DatasetReadContext = { params, port: fakePort(), signal: new AbortController().signal };
  return provider().read(ctx);
}

describe('sina:option-chain', () => {
  it('近月每侧最多 5 档，返回 T 报价', async () => {
    const payload = await read({ underlying: '510050' }) as {
      underlying: string; month: string; rows: Array<{ type: string; name: string; strike: number }>;
    };
    expect(payload).toMatchObject({ underlying: '510050', month: '2026-11' });
    expect(payload.rows).toHaveLength(4);
    expect(payload.rows[0]).toMatchObject({ type: 'call', name: 'CALL-2650', strike: 2.65 });
    expect(payload.rows[2]).toMatchObject({ type: 'put', name: 'PUT-2650' });
  });

  it('不支持的标的是 bad-args', async () => {
    await expect(read({ underlying: '000001' })).rejects.toMatchObject({ code: 'bad-args' });
  });
});
