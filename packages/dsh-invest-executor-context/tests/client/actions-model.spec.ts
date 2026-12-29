/**
 * Compose / 目录 / 痕迹的纯投影。
 * @module tests/client/actions-model
 */
import { describe, expect, test } from 'vitest';
import {
  catalogGroups,
  composeActionGroups,
  actionStatsOf,
  filterCatalog,
  filterTraces,
  mergeBuckets,
  sortedLatencySlices,
  schemaParamsOf,
  sortCatalog,
} from '../../src/client/actions-model.ts';
import { sessionView } from './helpers.tsx';

const entries = [
  { name: 'chart.run_script', side: 'host', title: 'run', args: {}, idempotency: 'mutable' },
  { name: 'quote.get', side: 'host', title: 'quote', args: {}, idempotency: 'pure' },
  { name: 'chart.set_symbol', side: 'host', title: 'set', args: {}, idempotency: 'pure' },
  { name: 'list_actions', side: 'host', title: 'list', args: {}, idempotency: 'pure' },
] as const;

describe('actions model', () => {
  test('compose groups follow executor order and put compose last', () => {
    const groups = composeActionGroups(sessionView());
    expect(groups.map((group) => group.id)).toEqual(['paper:binance:linear-usdt', 'live:longbridge:stock', 'compose']);
    expect(groups[0]).toMatchObject({ label: 'Binance Perp', mode: 'paper', total: 1, available: 1 });
    expect(groups[2]?.rows[0]?.name).toBe('session.status');
  });

  test('catalog groups use the first name segment in first-appearance order', () => {
    expect(catalogGroups(entries).map((group) => group.id)).toEqual(['chart', 'quote', '']);
    expect(filterCatalog(entries, 'CHAR', 'all').map((entry) => entry.name)).toEqual(['chart.run_script', 'chart.set_symbol']);
    expect(filterCatalog(entries, '', 'client')).toEqual([]);
    expect(filterCatalog(entries, '', 'host')).toHaveLength(4);
  });

  test('schema params keep declaration order and required marks', () => {
    expect(schemaParamsOf({
      type: 'object',
      required: ['qty'],
      properties: {
        qty: { type: 'number', description: '数量' },
        memo: { type: 'string' },
        side: { enum: ['buy', 'sell'] },
      },
    })).toEqual([
      { name: 'qty', type: 'number', required: true, description: '数量' },
      { name: 'memo', type: 'string', required: false },
      { name: 'side', type: 'enum', required: false },
    ]);
    expect(schemaParamsOf({ type: 'object' })).toEqual([]);
  });

  test('counts catalog entries by side and class', () => {
    const entries = [
      { name: 'chart.run_script', side: 'host', class: 'display', title: 'run', args: {}, idempotency: 'mutable' },
      { name: 'quote.get', side: 'host', class: 'headless', title: 'quote', args: {}, idempotency: 'pure' },
      { name: 'page.screenshot', side: 'client', class: 'render', title: 'shot', args: {}, idempotency: 'pure' },
    ] as const;
    expect(actionStatsOf(entries)).toMatchObject({ total: 3, host: 2, client: 1 });
    expect(actionStatsOf(entries).classes).toEqual(expect.arrayContaining([
      { key: 'display', count: 1 }, { key: 'headless', count: 1 }, { key: 'render', count: 1 },
    ]));
  });

  test('sorts full action aggregates and folds the tail with a weighted mean', () => {
    const traces = [
      { action: 'a.one', calls: 2, totalMs: 150, maxMs: 100 },
      { action: 'b.two', calls: 1, totalMs: 90, maxMs: 90 },
      { action: 'c.three', calls: 1, totalMs: 10, maxMs: 10 },
    ];
    expect(sortedLatencySlices(traces, 2)).toEqual([
      { action: 'a.one', calls: 2, totalMs: 150, avgMs: 75, maxMs: 100 },
      { action: '', calls: 2, totalMs: 100, avgMs: 50, maxMs: 90 },
    ]);
    expect(sortedLatencySlices(traces, 3)).toHaveLength(3);
    const many = [
      { action: 'slow.once', calls: 1, totalMs: 100, maxMs: 100 },
      { action: 'fast.many', calls: 3, totalMs: 60, maxMs: 20 },
      { action: 'mid.one', calls: 1, totalMs: 50, maxMs: 50 },
    ];
    expect(sortedLatencySlices(many, 2, 'count')[0]).toMatchObject({ action: 'fast.many', calls: 3 });
    expect(sortedLatencySlices(many, 2, 'name')[0]?.action).toBe('fast.many');
  });

  test('trend and latency reuse the full timeline at all supported densities', () => {
    const source = Array.from({ length: 48 }, (_, i) => ({
      start: 10 * i, end: 10 * i + 9, calls: 2, issues: 1, totalMs: 3,
    }));
    for (const count of [12, 16, 24, 48]) {
      const buckets = mergeBuckets(source, count);
      expect(buckets).toHaveLength(count);
      expect(buckets[0]!.start).toBe(0);
      expect(buckets.at(-1)!.end).toBe(479);
      expect(buckets.reduce((sum, bucket) => sum + bucket.calls, 0)).toBe(96);
      expect(buckets.reduce((sum, bucket) => sum + bucket.issues, 0)).toBe(48);
      expect(buckets.reduce((sum, bucket) => sum + bucket.totalMs, 0)).toBe(144);
    }
  });

  test('catalog sort uses call counts and name tiebreak', () => {
    const actions = [
      { name: 'a.one', side: 'host' as const, title: 'A', args: {}, idempotency: 'pure' as const },
      { name: 'b.two', side: 'client' as const, title: 'B', args: {}, idempotency: 'pure' as const },
      { name: 'c.three', side: 'host' as const, title: 'C', args: {}, idempotency: 'pure' as const },
    ];
    expect(sortCatalog(actions, 'calls', new Map([['a.one', 1], ['b.two', 2]])).map((a) => a.name)).toEqual(['b.two', 'a.one', 'c.three']);
    expect(sortCatalog(actions, 'side', new Map()).map((a) => a.name)).toEqual(['a.one', 'c.three', 'b.two']);
  });

  test('trace filters select one outcome at a time', () => {
    const base = { at: 1, action: 'a', meta: false, ms: 1, argKeys: [] };
    const traces = [
      { ...base, outcome: 'ok' as const },
      { ...base, outcome: 'rejected' as const, code: 'bad-args' },
      { ...base, outcome: 'failed' as const, code: 'timeout' },
    ];
    expect(filterTraces(traces, 'rejected').map((entry) => entry.outcome)).toEqual(['rejected']);
    expect(filterTraces(traces, 'failed').map((entry) => entry.outcome)).toEqual(['failed']);
    expect(filterTraces(traces, 'ok').map((entry) => entry.outcome)).toEqual(['ok']);
    expect(filterTraces(traces, 'all')).toHaveLength(3);
  });
});
