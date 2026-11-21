import { expect, it } from 'vitest';
import { TitleError, titleEventIfChanged, titleReducer, type TitleState } from '../src/title.ts';
import { ev } from './helpers/header.ts';

const STATE: TitleState = { text: 'A · binance/perp · paper', source: 'auto' };

it('does not append an equal title', () => {
  expect(titleEventIfChanged(STATE, STATE.text)).toBeUndefined();
  expect(titleEventIfChanged(undefined, 'A')).toEqual({ type: 'title/title', data: { text: 'A', source: 'auto' } });
  expect(titleEventIfChanged(STATE, 'B', 'manual')).toEqual({ type: 'title/title', data: { text: 'B', source: 'manual' } });
});

it('emits a pending event without seq or time', () => {
  const event = titleEventIfChanged(undefined, 'A');
  expect(event).toBeDefined();
  expect('seq' in event!).toBe(false);
  expect('time' in event!).toBe(false);
});

it('updates only on title/title and keeps other events by reference', () => {
  expect(titleReducer(STATE, ev(1, 'title/title', { text: 'B', source: 'manual' }))).toEqual({ text: 'B', source: 'manual' });
  expect(titleReducer(STATE, ev(2, 'turn/start', { turn: 1 }))).toBe(STATE);
  expect(titleReducer(undefined, ev(3, 'title/title', { text: 'C' }))).toEqual({ text: 'C', source: 'auto' });
});

it('rejects a title event without text', () => {
  expect(() => titleReducer(STATE, ev(1, 'title/title', { source: 'auto' }))).toThrow(TitleError);
});
