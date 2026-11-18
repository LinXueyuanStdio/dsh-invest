import { describe, expect, it } from 'vitest';
import { canonicalParams, datasetErrorOf, datasetTopicKey, isDatasetId } from '../../../../src/shared/invest/dataset.ts';
import { FeedError } from '../../../../src/host/feed/index.ts';

describe('dataset contract', () => {
  it('sorts object keys recursively', () => {
    expect(canonicalParams({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });
  it('rejects non-JSON, too deep, and too large params', () => {
    expect(canonicalParams({ a: undefined })).toBeUndefined();
    expect(canonicalParams({ a: () => 1 })).toBeUndefined();
    expect(canonicalParams({ a: { b: { c: { d: { e: { f: { g: { h: { i: 1 } } } } } } } } })).toBeUndefined();
    expect(canonicalParams({ a: 'x'.repeat(2049) })).toBeUndefined();
  });
  it('builds the topic key', () => {
    expect(datasetTopicKey('ws', 'eastmoney:hot-stocks', { b: 1, a: 2 }))
      .toBe('ws\u0000eastmoney:hot-stocks\u0000{"a":2,"b":1}');
  });
  it('validates namespaced ids', () => {
    expect(isDatasetId('eastmoney:hot-stocks')).toBe(true);
    expect(isDatasetId('hot-stocks')).toBe(false);
    expect(isDatasetId('Eastmoney:Hot')).toBe(false);
  });
  it('maps provider errors to the client code table', () => {
    expect(datasetErrorOf(new FeedError('rate-limited', 'x'))).toBe('rate-limited');
    expect(datasetErrorOf(new FeedError('bad-args', 'x'))).toBe('bad-request');
    expect(datasetErrorOf(new FeedError('cancelled', 'x'))).toBe('bad-request');
    expect(datasetErrorOf(new Error('x'))).toBe('upstream-error');
  });
});
