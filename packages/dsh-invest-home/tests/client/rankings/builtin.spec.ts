/**
 * 首页内置榜的行点击映射:同花顺人气 → A 股详情,加密榜 → Binance 现货对。
 */

import { describe, expect, it } from 'vitest';
import { homeRankingBuiltins } from '../../../src/client/rankings/builtin.ts';
import { builtinRanking } from './fixtures.ts';

describe('首页内置榜的行点击', () => {
  it('所有内置组件都从共享目录取得行路径', () => {
    for (const { entry } of homeRankingBuiltins()) {
      expect(entry.row).not.toHaveProperty('idPath');
      expect(entry).not.toHaveProperty('itemsPath');
      expect(builtinRanking(entry.id).entry.row.idPath).toBeTruthy();
    }
  });

  it('同花顺人气按 market / 代码段映射到腾讯 A 股 venue', () => {
    const { entry } = builtinRanking('dsh-invest-home:ths-hot');
    expect(entry.instrumentOf?.({ ticker: '600519', name: '贵州茅台', market: 'sh' }))
      .toEqual({ id: 'sh600519', target: { venue: 'tencent', ticker: 'sh600519' }, name: '贵州茅台' });
    expect(entry.instrumentOf?.({ ticker: '000001', name: '平安银行', market: 'sz' }))
      .toEqual({ id: 'sz000001', target: { venue: 'tencent', ticker: 'sz000001' }, name: '平安银行' });
    expect(entry.instrumentOf?.({ ticker: '60051', name: '坏行' })).toBeUndefined();
  });

  it('加密三张榜都给裸符号（交易对由核心按目录解析）,计价币不点', () => {
    for (const id of [
      'dsh-invest-home:crypto-market-cap',
      'dsh-invest-home:crypto-gainers',
      'dsh-invest-home:crypto-volume',
    ]) {
      const { entry } = builtinRanking(id);
      expect(entry.instrumentOf?.({ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin' }))
        .toEqual({ id: 'BTC', target: { ticker: 'BTC' }, name: 'Bitcoin' });
      expect(entry.instrumentOf?.({ id: 'tether', symbol: 'usdt', name: 'Tether' })).toBeUndefined();
    }
  });

  it('期货合约没有单合约 venue,保持不可点', () => {
    expect(builtinRanking('dsh-invest-home:futures-cffex').entry.instrumentOf).toBeUndefined();
  });
});
