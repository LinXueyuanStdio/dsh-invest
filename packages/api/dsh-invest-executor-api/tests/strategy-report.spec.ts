import { expect, it } from 'vitest';
import { checkpointStateOf, foldCheckpoint } from '../src/checkpoint.ts';
import { strategyReport } from '../src/strategy-report.ts';
import { BASE, apiOf, event } from './fixtures.ts';

const declaration = {
  kind: 'strategy', strategyId: 'arb', version: '1', expectedMode: 'paper', strategySessionId: 'one',
};
const link = event(11, 'plugin:strategy-link', declaration);
const observation = { kind: 'signal', summary: 'Hold', cycleId: 'tick-7', observedAt: 0,
  metrics: [{ name: 'spread', value: -0.1, unit: '%' }] };
const report = (seq: number, strategySessionId = 'one') =>
  event(seq, 'plugin:strategy-report', { strategySessionId, report: observation });

it('separates report observations from receipts and uses executor time for ordering', async () => {
  const api = apiOf([...BASE, link, report(12)]);
  const view = await api.snapshot('exs_1');
  expect(view.strategyReports).toEqual([{ ...observation, strategySessionId: 'one', seq: 12, receivedAt: 1012 }]);
  expect(view.inbox).toEqual((await apiOf(BASE).snapshot('exs_1')).inbox);
});

it('retains the recent window per instance across checkpoints and clears revoked instances', () => {
  const state = checkpointStateOf([...BASE, link,
    event(12, 'plugin:strategy-link', { ...declaration, strategySessionId: 'two' }), report(13, 'two'), report(14)]);
  const tail = Array.from({ length: 25 }, (_, index) => report(15 + index));
  const next = foldCheckpoint(JSON.parse(JSON.stringify(state)), tail);
  expect(next.strategyReports).toHaveLength(25);
  expect(next.strategyReports?.at(-1)?.strategySessionId).toBe('two');
  expect(next.strategyReports?.[0]?.seq).toBe(39);
  const revoked = foldCheckpoint(next, [event(40, 'plugin:strategy-link', { ...declaration, closed: true })]);
  expect(revoked.strategyReports?.map(row => row.seq)).toEqual([13]);
});

it('rejects identity overrides, arbitrary fields, invalid clocks and unbounded metric payloads', () => {
  for (const fields of [{ actor: 'agent' }, { summary: ' ' }, { observedAt: -1 }, { observedAt: 1.5 },
    { kind: 'metric', metrics: undefined }, { metrics: Array(9).fill(observation.metrics[0]) },
    { metrics: [{ name: 'v', value: NaN }] }, { metrics: [{ name: 'v', value: 0, token: 'bad' }] },
    { kind: 'filled' }, { summary: 'a'.repeat(401) }]) {
    expect(() => strategyReport({ ...observation, ...fields })).toThrow();
  }
});
