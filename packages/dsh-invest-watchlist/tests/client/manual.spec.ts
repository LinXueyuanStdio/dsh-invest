/**
 * 手动输入:把用户写的一行字折成 `venue:ticker`。
 *
 * venue 段只认 `/sources` 的 id/aliases —— 与 TradingView 导入共用同一张解析表。
 * 没有「裸 6 位代码默认走 tencent」这类缺省映射：猜一个没注册的交易所会得到一行
 * 永远没有价格的标的；源还没回来时返回 `sources-unavailable`，由界面给可重试提示。
 * @module tests/client/manual
 */

import { describe, expect, it } from 'vitest';
import { parseManualInstrument } from '../../src/client/manual.ts';

/** `/sources` 投影的替身。 */
const SOURCES = [
  { id: 'binance' },
  { id: 'coinbase' },
  { id: 'tencent', aliases: ['SSE', 'SZSE', 'BSE'] },
];

describe('parseManualInstrument', () => {
  it('venue:ticker 保留交易所,统一大小写', () => {
    expect(parseManualInstrument('tencent:600519', SOURCES)).toMatchObject({ ok: true, venue: 'tencent', ticker: '600519' });
    expect(parseManualInstrument('TENCENT:sh600519', SOURCES)).toMatchObject({ ok: true, venue: 'tencent', ticker: 'SH600519' });
    expect(parseManualInstrument('binance:btcusdt', SOURCES)).toMatchObject({ ok: true, venue: 'binance', ticker: 'BTCUSDT' });
    expect(parseManualInstrument('coinbase:eth-usd', SOURCES)).toMatchObject({ ok: true, venue: 'coinbase', ticker: 'ETH-USD' });
  });

  it('别名解析到源的规范 id', () => {
    expect(parseManualInstrument('SSE:600519', SOURCES)).toMatchObject({ ok: true, venue: 'tencent', ticker: '600519' });
    expect(parseManualInstrument('BSE:430047', SOURCES)).toMatchObject({ ok: true, venue: 'tencent', ticker: '430047' });
  });

  it('去掉首尾空白', () => {
    expect(parseManualInstrument('  tencent:600519  ', SOURCES)).toMatchObject({ ok: true, venue: 'tencent', ticker: '600519' });
  });

  it('没有前缀的裸代码被拒绝,不再猜 tencent', () => {
    expect(parseManualInstrument('600519', SOURCES)).toEqual({ ok: false, reason: 'bad-format' });
    expect(parseManualInstrument('sh600519', SOURCES)).toEqual({ ok: false, reason: 'bad-format' });
  });

  it('真实 workbench /sources：SSE/SZSE 按 ticker 在交易所源与 tencent 之间分流', () => {
    const workbench = [
      { id: 'sse' },
      { id: 'szse' },
      { id: 'tencent', aliases: ['SSE', 'SZSE', 'BSE'] },
    ];
    expect(parseManualInstrument('SSE:510050', workbench)).toMatchObject({ ok: true, venue: 'sse', ticker: '510050' });
    expect(parseManualInstrument('SSE:600519', workbench)).toMatchObject({ ok: true, venue: 'tencent', ticker: '600519' });
    expect(parseManualInstrument('SZSE:159915', workbench)).toMatchObject({ ok: true, venue: 'szse', ticker: '159915' });
    expect(parseManualInstrument('SZSE:000001', workbench)).toMatchObject({ ok: true, venue: 'tencent', ticker: '000001' });
    expect(parseManualInstrument('BSE:430047', workbench)).toMatchObject({ ok: true, venue: 'tencent', ticker: '430047' });
  });

  it('只有 sse 源时,非 ETF 的 SSE 代码被拒绝而不是塞给 sse', () => {
    expect(parseManualInstrument('SSE:600519', [{ id: 'sse' }])).toEqual({
      ok: false,
      reason: 'unknown-venue',
      venue: 'sse',
    });
  });

  it('未知交易所被拒绝,原因与 venue 都可读', () => {
    expect(parseManualInstrument('nasdaq:aapl', SOURCES)).toEqual({
      ok: false,
      reason: 'unknown-venue',
      venue: 'nasdaq',
    });
  });

  it('拿不到 /sources 时不猜:返回 sources-unavailable', () => {
    expect(parseManualInstrument('tencent:600519')).toEqual({ ok: false, reason: 'sources-unavailable' });
    expect(parseManualInstrument('600519', undefined)).toEqual({ ok: false, reason: 'sources-unavailable' });
  });

  it.each([
    ['', '空串'],
    ['   ', '空白'],
    [':600519', '缺 venue'],
    ['tencent:', '缺 ticker'],
    ['tencent:600 519', 'ticker 里有空格'],
    ['TENCENT:600519:extra', '第二个冒号'],
    ['1bad:600519', 'venue 以数字开头'],
    ['12345', '5 位数字'],
    ['BTCUSDT', '不是 A 股代码也没有 venue'],
  ])('拒绝 %s(%s)', (raw) => {
    expect(parseManualInstrument(raw, SOURCES)).toEqual({ ok: false, reason: 'bad-format' });
  });
});
