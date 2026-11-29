/**
 * Tiingo 静态目录：美股蓝筹种子，纯静态不读上游。
 * @module tests/static-catalog
 */

import { describe, expect, it } from 'vitest';
import type { EgressPort } from 'dsh-invest';
import { createTokenGate } from '../src/host/gate.ts';
import { tiingoManifests } from '../src/shared/manifest.ts';

const auth = { headers: () => ({ Authorization: 'Token k' }) };
const gate = createTokenGate({ limit: 1, windowMs: 60_000, now: () => 0, waitMs: 0 });

/** 目录不该读上游：出站面被调用就说明实现偷偷发了请求。 */
const NO_EGRESS: EgressPort = {
  fetchJson: async () => { throw new Error('tiingo catalog must not fetch'); },
};

async function catalogRows() {
  const manifest = tiingoManifests({ auth, gate })[0]!;
  const facet = manifest.facets.catalog;
  if (facet === undefined) throw new Error('tiingo manifest 没有 catalog 切面');
  return { manifest, facet, rows: await facet.list('stock', NO_EGRESS) };
}

describe('tiingo 静态目录', () => {
  it('manifest 带 catalog，且在必抛的 port 上仍返回行', async () => {
    const { facet, rows } = await catalogRows();
    expect(facet.caps.names).toBe(true);
    expect(rows.length).toBeGreaterThanOrEqual(60);
  });

  it('ticker 唯一、非空，且通过 manifest 的 matcher', async () => {
    const { manifest, rows } = await catalogRows();
    const symbols = manifest.markets[0]!.symbols;
    if (!('matches' in symbols)) throw new Error('tiingo 的标的语法应为 matches 谓词');
    const matches = symbols.matches;
    const tickers = rows.map((row) => row.ticker);
    for (const ticker of tickers) {
      expect(ticker.trim()).not.toBe('');
      expect(matches(ticker)).toBe(true);
    }
    expect(new Set(tickers).size).toBe(tickers.length);
  });

  it('每行都有展示名', async () => {
    const { rows } = await catalogRows();
    expect(rows.every((row) => (row.description ?? '').trim() !== '')).toBe(true);
  });

  it('抽查已知标的', async () => {
    const { rows } = await catalogRows();
    const tickers = new Set(rows.map((row) => row.ticker));
    for (const ticker of ['AAPL', 'META', 'BRK.B']) expect(tickers.has(ticker)).toBe(true);
  });
});
