import { expect, it } from 'vitest';
import { buildChatRows } from '../src/chat-row-model.ts';
import { translatorFor } from '../src/i18n.ts';
import { sessionView } from './helpers.ts';

const t = translatorFor('zh');

it('keeps the trigger on the turn row and stamps the end time', () => {
  const activity = [
    { seq: 1, time: 1_000, type: 'cycle/start', data: { turn: 1, cycleId: 'cy_1', stimulus: { cause: 'bar', barCount: 12 } } },
    { seq: 2, time: 68_000, type: 'cycle/end', data: { turn: 1, cycleId: 'cy_1', reason: 'completed' } },
  ];
  const rows = buildChatRows(sessionView(), t, [], activity);
  const turn = rows.find((row) => row.kind === 'turn');
  expect(turn).toBeDefined();
  expect(turn!.turnCause).toBe('bar');
  expect(turn!.turnBars).toBe(12);
  expect(turn!.turnEndTime).toBe(68_000);
  expect(turn!.turnClosed).toBe(true);
});

it('leaves the end time off while the turn is open', () => {
  const rows = buildChatRows(sessionView(), t, [], [
    { seq: 1, time: 1_000, type: 'cycle/start', data: { turn: 1, cycleId: 'cy_1', stimulus: { cause: 'schedule' } } },
  ]);
  const turn = rows.find((row) => row.kind === 'turn');
  expect(turn!.turnCause).toBe('schedule');
  expect(turn!.turnEndTime).toBeUndefined();
});
