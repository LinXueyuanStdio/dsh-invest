/**
 * 纯查询:去重、过滤、排序、统计。
 */

import { describe, expect, it } from 'vitest';
import {
  GROUP_ALL,
  QUOTE_DELAYED_MS,
  QUOTE_LIVE_MS,
  averagePctOf,
  dedupeAll,
  displayNameOf,
  filterItems,
  groupStats,
  quoteStatusKey,
  quoteStatusOf,
  sortItems,
} from '../../src/client/query.ts';
import type { WatchlistDocument, WatchlistItem, WatchlistQuote } from 'dsh-invest/client/service';

/** 测试夹具：按新投影形状补齐 provider/ticker/family。 */
function identityOf(instrumentId: string, patch: Partial<WatchlistItem>): Partial<WatchlistItem> {
  const [provider = '', ...rest] = instrumentId.split(':');
  const market = patch.market;
  const family = patch.family
    ?? (market === 'linear-usdt' || market === 'inverse-usdt' ? 'perp' : market === 'spot' ? 'spot' : undefined);
  return {
    ...(provider === '' ? {} : { provider }),
    ...(rest.length === 0 ? {} : { ticker: rest.join(':') }),
    ...(family === undefined ? {} : { family }),
  };
}


/** 一条 membership。 */
function item(id: string, instrument: string, group: string, patch: Partial<WatchlistItem> = {}): WatchlistItem {
  const identity = identityOf(instrument, patch);
  return {
    id,
    instrumentId: instrument as never,
    groupId: group,
    order: 0,
    addedAt: 1,
    ...identity,
    ...patch,
  };
}

/** 用例里的「现在」。行情默认是这一秒的,所以状态是实时。 */
const NOW = 1_700_000_000_000;

/** 一只行情。 */
function quote(instrument: string, pct: number, name = instrument, code = instrument): WatchlistQuote {
  return {
    instrumentId: instrument as never,
    name,
    code,
    price: 10 + pct,
    prevClose: 10,
    pct,
    chg: pct,
    providerId: 'test:x',
    asOf: NOW,
    fetchedAt: NOW,
    stale: false,
  };
}

const groups = [
  { id: 'g1', name: '核心', parentId: null, order: 0 },
  { id: 'g2', name: '科技', parentId: null, order: 1 },
  { id: 'g2a', name: '半导体', parentId: 'g2', order: 0 },
];

/** 一份文档。 */
function document(items: WatchlistItem[]): Pick<WatchlistDocument, 'items' | 'groups' | 'labels'> {
  return { items, groups, labels: { 'cn:600519': { code: '600519', name: '贵州茅台', updatedAt: 1 } } };
}

describe('显示名', () => {
  it('labels 优先,行情兜底,最后是代码', () => {
    const withQuote = displayNameOf(item('i', 'cn:600519', 'g1'), quote('cn:600519', 1, '茅台', '600519'), undefined);
    // 行情没给 market 时仍从 instrumentId 补出 venue,不再让 identity 只有代码。
    expect(withQuote).toEqual({ name: '茅台', code: '600519', market: 'CN' });
    const withLabel = displayNameOf(item('i', 'cn:600519', 'g1'), undefined, {
      'cn:600519': { code: '600519', name: '贵州茅台', market: 'SH', updatedAt: 1 },
    });
    expect(withLabel).toEqual({ name: '贵州茅台', code: '600519', market: 'SH' });
    const raw = displayNameOf(item('i', 'cn:000001', 'g1'), undefined, undefined);
    // 用条目自带的 ticker,而不是把整串当名字(那样名字格里会同时出现两遍)。
    expect(raw.name).toBe('000001');
    expect(raw.code).toBe('000001');
    expect(raw.market).toBe('CN');
  });

  it('有 labels 时以 labels 为准:行情自带的目录名不覆盖加入时的名字', () => {
    // 腾讯目录里 300223 叫「君正股份」,加入时选中的是「北京君正」;两条报价路径
    // (HTTP 的 bar-quotes 与 mux 的 quoteService)谁后到都不该把这一行改名。
    const labels = { 'tencent:300223': { code: '300223', name: '北京君正', market: 'TENCENT', updatedAt: 1 } };
    const fromCatalog = displayNameOf(
      item('i', 'tencent:300223', 'g1', { provider: 'tencent' }),
      quote('tencent:300223', 1, '君正股份', '300223'),
      labels,
    );
    expect(fromCatalog.name).toBe('北京君正');
    // 行情 name 只是代码时同理(腾讯 A 股只回代码)。
    const codeOnly = displayNameOf(
      item('i', 'tencent:603986', 'g1', { provider: 'tencent' }),
      quote('tencent:603986', 1, '603986', '603986'),
      { 'tencent:603986': { code: '603986', name: '兆易创新', market: 'TENCENT', updatedAt: 1 } },
    );
    expect(codeOnly.name).toBe('兆易创新');
  });

  it('条目自带 ticker 时,四段 id 的市场段不进名字/代码', () => {
    expect(displayNameOf(
      item('i', 'binance:spot:BTCUSDT', 'g1', { provider: 'binance', market: 'spot', ticker: 'BTCUSDT' }),
      undefined,
      undefined,
    )).toEqual({ name: 'BTCUSDT', code: 'BTCUSDT', market: 'BINANCE' });
  });

  it('条目自带 provider 时,没有行情/标签也显示这个来源(不靠 instrumentId 前缀)', () => {
    expect(displayNameOf(item('i', 'old:BTCUSDT', 'g1', { provider: 'binance' }), undefined, undefined))
      .toEqual({ name: 'BTCUSDT', code: 'BTCUSDT', market: 'BINANCE' });
  });

  it('没有冒号的 instrumentId 整段当 code', () => {
    expect(displayNameOf(item('i', 'BTCUSDT', 'g1'), undefined, undefined).code).toBe('BTCUSDT');
  });

  it('完全没有行情:解析 venue:ticker,名字与代码都是 ticker,venue 进 market', () => {
    // 旧行为是 name = `binance:TST0000`、code = `TST0000`:名字格里同一只票写两遍。
    const noQuote = displayNameOf(item('i', 'binance:TST0000', 'g1'), undefined, undefined);
    expect(noQuote).toEqual({ name: 'TST0000', code: 'TST0000', market: 'BINANCE' });
    // labels 有名字时优先用它,但 market 仍来自解析出的 venue。
    const labelled = displayNameOf(item('i', 'binance:TST0000', 'g1'), undefined, {
      'binance:TST0000': { name: 'Test', code: 'TST', market: 'BINANCE', updatedAt: 1 },
    });
    expect(labelled).toEqual({ name: 'Test', code: 'TST', market: 'BINANCE' });
    // 畸形 id 不编身份。
    expect(displayNameOf(item('i', ':TST', 'g1'), undefined, undefined)).toEqual({ name: 'TST', code: 'TST' });
  });

  it('旧条目没有 ticker 时用报价行的 ticker,名字格里不出现整串 id', () => {
    // 手动输入/agent 写入的条目可能只有 instrumentId + provider;报价链路解析出的
    // ticker 是这里唯一的代码来源。
    const old: WatchlistItem = {
      id: 'i',
      instrumentId: 'tencent:600519' as never,
      provider: 'tencent',
      groupId: 'g1',
      order: 0,
      addedAt: 1,
    };
    const quoteWithoutName: WatchlistQuote = {
      instrumentId: 'tencent:600519' as never,
      ticker: '600519',
      price: 1500,
      prevClose: 1490,
      pct: 1,
      chg: 10,
      providerId: 'test:x',
      asOf: NOW,
      fetchedAt: NOW,
      stale: false,
    };
    expect(displayNameOf(old, quoteWithoutName, undefined))
      .toEqual({ name: '600519', code: '600519', market: 'TENCENT' });
    // 目录补回了名字时用名字(与 bar-quotes 那条路径同一个结果)。
    expect(displayNameOf(old, { ...quoteWithoutName, name: '贵州茅台' }, undefined))
      .toEqual({ name: '贵州茅台', code: '600519', market: 'TENCENT' });
  });
});

describe('「全部」去重', () => {
  it('同一 instrumentId 只留一条;pinned 取任一为真;note 取第一条', () => {
    const deduped = dedupeAll([
      item('a', 'cn:1', 'g1', { note: '第一条' }),
      item('b', 'cn:1', 'g2', { pinned: true, note: '第二条' }),
      item('c', 'cn:2', 'g1'),
    ]);
    expect(deduped.map((one) => one.id)).toEqual(['a', 'c']);
    expect(deduped[0]?.pinned).toBe(true);
    expect(deduped[0]?.note).toBe('第一条');
  });
});

describe('过滤', () => {
  it('「全部」按 instrumentId 去重;组视图保留 membership 并含直接子组', () => {
    const doc = document([
      item('a', 'cn:1', 'g1'),
      item('b', 'cn:1', 'g2a'),
      item('c', 'cn:2', 'g2'),
    ]);
    expect(filterItems(doc, { q: '', groupId: GROUP_ALL }).map((one) => one.id)).toEqual(['a', 'c']);
    expect(filterItems(doc, { q: '', groupId: 'g2' }).map((one) => one.id)).toEqual(['b', 'c']);
    expect(filterItems(doc, { q: '', groupId: 'g2a' }).map((one) => one.id)).toEqual(['b']);
    // 不存在的分组不抛,返回空(界面会回落到「全部」)。
    expect(filterItems(doc, { q: '', groupId: 'nope' })).toEqual([]);
  });

  it('搜索命中名称/代码/instrumentId/备注/标签', () => {
    const doc = document([
      item('a', 'cn:600519', 'g1', { note: '长期跟踪', tags: ['白酒'] }),
      item('b', 'cn:000001', 'g1'),
    ]);
    expect(filterItems(doc, { q: '茅台', groupId: GROUP_ALL }).map((one) => one.id)).toEqual(['a']);
    expect(filterItems(doc, { q: '600519', groupId: GROUP_ALL }).map((one) => one.id)).toEqual(['a']);
    expect(filterItems(doc, { q: '长期', groupId: GROUP_ALL }).map((one) => one.id)).toEqual(['a']);
    expect(filterItems(doc, { q: '白酒', groupId: GROUP_ALL }).map((one) => one.id)).toEqual(['a']);
    expect(filterItems(doc, { q: 'CN:000001', groupId: GROUP_ALL }).map((one) => one.id)).toEqual(['b']);
    expect(filterItems(doc, { q: '没有', groupId: GROUP_ALL })).toEqual([]);
  });

  it('行情里的名称也参与搜索', () => {
    const doc = document([item('a', 'cn:1', 'g1')]);
    const quotes = new Map([['cn:1', quote('cn:1', 0, '行情名', '999999')]]);
    expect(filterItems(doc, { q: '行情名', groupId: GROUP_ALL }, quotes).map((one) => one.id)).toEqual(['a']);
  });
});

describe('排序', () => {
  const items = [
    item('a', 'cn:1', 'g1', { order: 2 }),
    item('b', 'cn:2', 'g1', { order: 1 }),
    item('c', 'cn:3', 'g1', { order: 1 }),
  ];
  const quotes = new Map([
    ['cn:1', quote('cn:1', 2)],
    ['cn:2', quote('cn:2', -1)],
  ]);

  it('order 升/降序;相同值按原顺序(稳定)', () => {
    expect(sortItems(items, quotes, undefined, 'order', 'asc').map((one) => one.id)).toEqual(['b', 'c', 'a']);
    expect(sortItems(items, quotes, undefined, 'order', 'desc').map((one) => one.id)).toEqual(['a', 'b', 'c']);
  });

  it('pct/price 等行情列:升序时没有行情的排在最后', () => {
    expect(sortItems(items, quotes, undefined, 'pct', 'asc').map((one) => one.id)).toEqual(['b', 'a', 'c']);
    expect(sortItems(items, quotes, undefined, 'pct', 'desc').map((one) => one.id)).toEqual(['a', 'b', 'c']);
  });

  it('name / amount / turnover / vr / pinned / 未知 key', () => {
    const quoted = new Map([
      ['cn:1', { ...quote('cn:1', 1, 'B'), amount: 2, turnover: 1, vr: 3 }],
      ['cn:2', { ...quote('cn:2', 1, 'A'), amount: 1, turnover: 2, vr: 1 }],
    ]);
    // cn:3 没有行情:回落显示 ticker「3」,按名字升序排在 A/B 前面。
    expect(sortItems(items, quoted, undefined, 'name', 'asc')[0]?.id).toBe('c');
    expect(sortItems(items, quoted, undefined, 'amount', 'asc')[0]?.id).toBe('b');
    expect(sortItems(items, quoted, undefined, 'turnover', 'desc')[0]?.id).toBe('b');
    expect(sortItems(items, quoted, undefined, 'vr', 'desc')[0]?.id).toBe('a');
    expect(sortItems(
      [item('x', 'cn:1', 'g1', { pinned: true }), item('y', 'cn:2', 'g1')],
      new Map(),
      undefined,
      'pinned',
      'desc',
    )[0]?.id).toBe('x');
    expect(sortItems(items, quoted, undefined, 'nope', 'asc').map((one) => one.id)).toEqual(['b', 'c', 'a']);
  });
});

describe('分组统计', () => {
  it('计数、均值(没有行情时不给均值)、父组包含子组、全部去重', () => {
    const doc = document([
      item('a', 'cn:1', 'g1'),
      item('b', 'cn:2', 'g2'),
      item('c', 'cn:3', 'g2a'),
      item('d', 'cn:1', 'g2a'),
    ]);
    const quotes = new Map([
      ['cn:1', quote('cn:1', 2)],
      ['cn:2', quote('cn:2', -2)],
    ]);
    const stats = groupStats(doc, quotes, NOW);
    expect(stats.get('g1')).toEqual({ count: 1, avgPct: 2 });
    expect(stats.get('g2a')).toEqual({ count: 2, avgPct: 2 });
    // 父组 g2:自己 1 条 + 子组 2 条;均值只算有行情的 1 + 2 条。
    expect(stats.get('g2')?.count).toBe(3);
    expect(stats.get('g2')?.avgPct).toBe(0);
    expect(stats.get(GROUP_ALL)?.count).toBe(3);
    expect(stats.get(GROUP_ALL)?.avgPct).toBe(0);
  });

  it('没有行情的组只有计数;空文档时「全部」为 0', () => {
    const stats = groupStats(document([]), new Map(), NOW);
    expect(stats.get(GROUP_ALL)).toEqual({ count: 0 });
    expect(stats.get('g1')).toEqual({ count: 0 });
  });

  it('过期行情不进均值,计数照旧', () => {
    const doc = document([
      item('a', 'cn:1', 'g1'),
      item('b', 'cn:2', 'g1'),
    ]);
    const quotes = new Map([
      ['cn:1', quote('cn:1', 2)],
      ['cn:2', { ...quote('cn:2', 100), asOf: NOW - QUOTE_DELAYED_MS - 1 }],
    ]);
    const stats = groupStats(doc, quotes, NOW);
    // 两只都在计数里,均值只算新鲜的那只。
    expect(stats.get('g1')).toEqual({ count: 2, avgPct: 2 });
    expect(stats.get(GROUP_ALL)).toEqual({ count: 2, avgPct: 2 });
  });

  it('非有限的 pct 不参与均值', () => {
    const doc = document([item('a', 'cn:1', 'g1'), item('b', 'cn:2', 'g1')]);
    const quotes = new Map([
      ['cn:1', quote('cn:1', 4)],
      ['cn:2', { ...quote('cn:2', Number.NaN) }],
    ]);
    expect(groupStats(doc, quotes, NOW).get('g1')).toEqual({ count: 2, avgPct: 4 });
  });
});

describe('行情状态', () => {
  it('实时 / 延迟 / 过期 / 无行情 按 bar 年龄与阈值分组', () => {
    const fresh = quote('cn:1', 1);
    expect(quoteStatusOf(undefined, NOW)).toBe('noQuote');
    expect(quoteStatusOf(fresh, NOW)).toBe('live');
    expect(quoteStatusOf(fresh, NOW + QUOTE_LIVE_MS)).toBe('live');
    expect(quoteStatusOf(fresh, NOW + QUOTE_LIVE_MS + 1)).toBe('delayed');
    expect(quoteStatusOf(fresh, NOW + QUOTE_DELAYED_MS)).toBe('delayed');
    expect(quoteStatusOf(fresh, NOW + QUOTE_DELAYED_MS + 1)).toBe('stale');
    // 时钟比 bar 慢(上游时间略微超前)时仍然是实时,不因为负年龄炸成过期。
    expect(quoteStatusOf(fresh, NOW - 60_000)).toBe('live');
    // asOf 不是有限数时按过期处理:宁可说旧,也不要给一个没有时间的价格盖章。
    expect(quoteStatusOf({ ...fresh, asOf: Number.NaN }, NOW)).toBe('stale');
  });

  it('模拟来源盖过实时;但过期优先于模拟', () => {
    const simulated = { ...quote('cn:1', 1), providerId: 'dsh-invest:simulated' };
    expect(quoteStatusOf(simulated, NOW)).toBe('simulated');
    expect(quoteStatusOf(simulated, NOW + QUOTE_DELAYED_MS + 1)).toBe('stale');
    expect(quoteStatusKey(quoteStatusOf(simulated, NOW))).toBe('status.simulated');
  });

  it('averagePctOf:过期/无行情/非有限值都不参与平均', () => {
    const fresh = quote('cn:1', 3);
    expect(averagePctOf(fresh, NOW)).toBe(3);
    expect(averagePctOf(undefined, NOW)).toBeUndefined();
    expect(averagePctOf({ ...fresh, pct: Number.POSITIVE_INFINITY }, NOW)).toBeUndefined();
    expect(averagePctOf(fresh, NOW + QUOTE_DELAYED_MS + 1)).toBeUndefined();
  });
});
