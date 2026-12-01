/**
 * 首页黄金白银：用 `infoway.fx` 的最近两根日线算涨跌幅。
 *
 * @module tests/metals
 */

import { describe, expect, it } from 'vitest';
import type { DatasetReadContext } from 'dsh-invest';
import { createMetalsDataset } from '../src/host/metals.ts';
import { klineEnvelope, keyOptions, portOf, quietClient } from './helpers.ts';

/** 两根日线。 */
function rowsOf(prev: number, last: number): Array<Record<string, unknown>> {
  return [
    { t: String(Date.parse('2026-11-20T00:00:00Z') / 1000), o: String(prev), h: String(prev), l: String(prev), c: String(prev), v: '1' },
    { t: String(Date.parse('2026-11-21T00:00:00Z') / 1000), o: String(last), h: String(last), l: String(last), c: String(last), v: '1' },
  ];
}

/** 按请求里的产品路由。 */
function portFor(xau: Array<Record<string, unknown>>, xag: Array<Record<string, unknown>>) {
  return portOf((call) => {
    const body = JSON.stringify(call.body ?? {});
    return body.includes('XAUUSD') ? klineEnvelope('XAUUSD', xau) : klineEnvelope('XAGUSD', xag);
  });
}

/** 读一次。 */
async function read(port: ReturnType<typeof portFor>): Promise<unknown> {
  const dataset = createMetalsDataset({
    client: quietClient(),
    ...keyOptions(),
    now: () => Date.parse('2026-11-21T12:00:00Z'),
  });
  const ctx: DatasetReadContext = { params: {}, port, signal: new AbortController().signal };
  return await dataset.read(ctx);
}

describe('infoway:metals', () => {
  it('两根日线算出涨跌幅', async () => {
    const payload = await read(portFor(rowsOf(2000, 2100), rowsOf(25, 24))) as {
      quotes: unknown[]; unavailable: string[];
    };
    expect(payload.quotes).toEqual([
      { id: 'xau', price: 2100, changePct: 5 },
      { id: 'xag', price: 24, changePct: -4 },
    ]);
    expect(payload.unavailable).toEqual([]);
  });

  it('一个产品没有数据时进 unavailable', async () => {
    const payload = await read(portFor(rowsOf(2000, 2100), [])) as {
      quotes: unknown[]; unavailable: string[];
    };
    expect(payload.quotes).toHaveLength(1);
    expect(payload.unavailable).toEqual(['xag']);
  });
});
