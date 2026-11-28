/**
 * 热榜两条 dataset 的解析:缺字段不编数据、涨跌幅方向、快讯时间与重复摘要。
 *
 * @module tests/client/hotboard/rows
 */

import { describe, expect, it } from 'vitest';
import {
  clockOf,
  parseHot,
  parseWire,
  pctOf,
  summaryAddsInfo,
} from '../../../src/client/hotboard/rows.ts';

describe('人气榜解析', () => {
  it('按名次排序,缺代码/名称的行跳过,其余字段原样保留', () => {
    const rows = parseHot({
      items: [
        { ticker: '000530', name: '第三', rank: 3 },
        { ticker: '', name: '缺代码', rank: 1 },
        { ticker: '002242', name: '第一', rank: 1, changePct: 1.2, rankChange: 2, concepts: ['a', 'b'], tag: '首板' },
        { name: '缺代码2', rank: 2 },
        { ticker: '600410', name: '第二', rank: 2, reason: '归因' },
      ],
    });
    expect(rows.map((row) => row.ticker)).toEqual(['002242', '600410', '000530']);
    expect(rows[0]).toMatchObject({ rankChange: 2, tag: '首板', concepts: ['a', 'b'] });
    expect(rows[1]?.reason).toBe('归因');
    // 缺的字段不拿 0 顶替。
    expect(rows[2]?.changePct).toBeUndefined();
  });

  it('载荷形状不对时给空数组,不抛', () => {
    expect(parseHot(null)).toEqual([]);
    expect(parseHot({ items: 'nope' })).toEqual([]);
  });
});

describe('快讯解析', () => {
  it('只认 http(s) 链接,缺 id/标题的行跳过', () => {
    const rows = parseWire({
      items: [
        { id: 'n1', title: '有链接', time: '2026-11-21 03:41:00', url: 'https://example.test/n1' },
        { id: 'n2', title: '坏链接', time: '2026-11-21 03:36:00', url: 'javascript:alert(1)' },
        { id: '', title: '缺 id' },
      ],
    });
    expect(rows.map((row) => row.id)).toEqual(['n1', 'n2']);
    expect(rows[0]?.url).toBe('https://example.test/n1');
    expect(rows[1]?.url).toBeUndefined();
  });

  it('时间只画时钟;认不出时原样返回', () => {
    expect(clockOf('2026-11-21 03:41:00')).toBe('03:41');
    expect(clockOf('刚刚')).toBe('刚刚');
  });

  it('与标题重复的摘要不再画第二遍', () => {
    expect(summaryAddsInfo('恐慌指数升破 32 点。', '恐慌指数升破 32 点')).toBe(false);
    expect(summaryAddsInfo('标题', '另一个完全不同的摘要')).toBe(true);
    expect(summaryAddsInfo('标题', undefined)).toBe(false);
  });
});

describe('涨跌幅', () => {
  it('缺值画破折号并归到中性', () => {
    expect(pctOf(undefined)).toEqual({ text: '—', tone: 'flat' });
    expect(pctOf(Number.NaN)).toEqual({ text: '—', tone: 'flat' });
  });

  it('方向与文本一致', () => {
    expect(pctOf(3.71)).toEqual({ text: '+3.71%', tone: 'up' });
    expect(pctOf(-7.21)).toEqual({ text: '-7.21%', tone: 'down' });
    expect(pctOf(0)).toEqual({ text: '0.00%', tone: 'flat' });
  });
});
