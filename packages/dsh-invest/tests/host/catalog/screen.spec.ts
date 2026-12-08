import { describe, expect, it } from 'vitest';
import {
  CatalogScreenError,
  screenRowOf,
  validateScreenSql,
} from '../../../src/host/catalog/screen.ts';

describe('text2sql 的 SQL 白名单', () => {
  it('接受 SELECT/WITH、CTE 与别名', () => {
    expect(validateScreenSql('SELECT * FROM screen_instrument')).toBe('SELECT * FROM screen_instrument');
    expect(validateScreenSql('select venue, ticker from screen_instrument where asset_class = \'etf\''))
      .toContain('screen_instrument');
    expect(validateScreenSql(
      'WITH etf AS (SELECT * FROM screen_instrument WHERE asset_class = \'etf\') SELECT * FROM etf',
    )).toContain('WITH etf');
    expect(validateScreenSql('SELECT * FROM screen_instrument AS s JOIN screen_instrument AS b ON 1=1'))
      .toContain('JOIN');
    expect(validateScreenSql('SELECT * FROM (SELECT * FROM screen_instrument) LIMIT 3'))
      .toContain('LIMIT 3');
  });

  it('拒绝写操作、内部表、注释与多语句', () => {
    for (const sql of [
      'DELETE FROM screen_instrument',
      'SELECT * FROM slot',
      'SELECT * FROM active_instrument',
      'SELECT * FROM screen_instrument; SELECT 1',
      'SELECT * FROM screen_instrument -- comment',
      'PRAGMA user_version',
      'WITH RECURSIVE x AS (SELECT 1) SELECT * FROM x',
      'SELECT * FROM screen_instrument, json_each(\'[]\')',
    ]) {
      expect(() => validateScreenSql(sql), sql).toThrow(CatalogScreenError);
    }
  });

  it('结果必须带 venue/ticker', () => {
    expect(() => screenRowOf({ ticker: 'A' })).toThrow('venue 与 ticker');
    expect(screenRowOf({
      venue: 'sse', ticker: '510050', market: 'etf', asset_class: 'etf',
      name: '50ETF', price: 2.5, change_pct: -0.4, turnover: 10,
    })).toMatchObject({
      venue: 'sse', ticker: '510050', market: 'etf', name: '50ETF',
      assetClass: 'etf', price: 2.5, changePct: -0.4, turnover: 10,
    });
  });
});
