import { expect, it } from 'vitest';
import * as title from '../src/index.ts';
import { appendSessionTitle, type PendingTitleEvent } from '../src/title.ts';
import { ev, headerWith, PAPER_PERP } from './helpers/header.ts';

const HEADER = headerWith([PAPER_PERP]);

it('appends exactly one event across repeated calls and returns the effective text', async () => {
  const events: PendingTitleEvent[] = [];
  const append = async (event: PendingTitleEvent) => {
    events.push(event);
  };

  const first = await appendSessionTitle({ header: HEADER, events: [], append });
  expect(first).toBe('执行会话 · binance/perp · paper');
  expect(events).toHaveLength(1);

  const typedEvents = events.map((event, index) => ({ ...event, seq: index + 1, time: index + 1 }));
  const second = await appendSessionTitle({ header: HEADER, events: typedEvents, append });
  expect(second).toBe(first);
  expect(events).toHaveLength(1);
});

it('keeps a manual title and appends nothing', async () => {
  const events = [ev(1, 'title/title', { text: '手动标题', source: 'manual' })];
  const appended: unknown[] = [];
  const text = await appendSessionTitle({ header: HEADER, events, append: async (event) => { appended.push(event); } });
  expect(text).toBe('手动标题');
  expect(appended).toEqual([]);
});

it('exports the package surface', () => {
  expect(title.deriveExecutorSessionTitle).toBeTypeOf('function');
  expect(title.titleReducer).toBeTypeOf('function');
  expect(title.planTitleWrite).toBeTypeOf('function');
  expect(title.appendSessionTitle).toBeTypeOf('function');
});
