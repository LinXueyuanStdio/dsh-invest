import { expect, it } from 'vitest';
import { createProjectionRegistry, foldEvents, ProjectionError } from '../src/projection.ts';
import { ev } from './helpers/events.ts';

it('registers once and disposes idempotently', () => {
  const registry = createProjectionRegistry();
  const projection = { initialState: () => 0, apply: (state: number) => state + 1 };
  const dispose = registry.register('counter', projection);
  expect(registry.list()).toEqual(['counter']);
  expect(() => registry.register('counter', projection)).toThrow('duplicate');
  dispose();
  dispose();
  expect(registry.list()).toEqual([]);
  expect(registry.register('counter', projection)).toBeTypeOf('function');
});

it('folds every event in order and never mutates the input', () => {
  const events = [ev(1, 'title/title', { text: 'a' }), ev(2, 'title/title', { text: 'b' })];
  const seen: number[] = [];
  const count = foldEvents({
    initialState: () => 0,
    apply: (state, event) => {
      seen.push(event.seq);
      return state + 1;
    },
  }, events);
  expect(count).toBe(2);
  expect(seen).toEqual([1, 2]);
  expect(events.map((event) => event.seq)).toEqual([1, 2]);
});

it('carries a stable error code', () => {
  expect(new ProjectionError('duplicate', 'x')).toMatchObject({ code: 'duplicate', name: 'ProjectionError' });
});
