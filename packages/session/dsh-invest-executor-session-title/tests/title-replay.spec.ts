import { expect, it } from 'vitest';
import { latestTitle, planTitleWrite } from '../src/title.ts';
import { ev, headerWith, PAPER_PERP } from './helpers/header.ts';

const HEADER = headerWith([PAPER_PERP]);

it('reopens at the latest title and never regenerates over a manual one', () => {
  const events = [ev(1, 'title/title', { text: '手动标题', source: 'manual' })];
  expect(latestTitle(events)?.text).toBe('手动标题');
  expect(planTitleWrite(HEADER, { strategyName: '新组合' }, events)).toBeUndefined();
  expect(latestTitle([...events, ev(2, 'title/title', { text: '更新', source: 'manual' })])?.text).toBe('更新');
});

it('appends an automatic title when none exists', () => {
  expect(planTitleWrite(HEADER, { strategyName: '组合' }, [])).toEqual({
    type: 'title/title',
    data: { text: '组合 · binance/perp · paper', source: 'auto' },
  });
});

it('does not append when the derived title equals the latest automatic title', () => {
  const events = [ev(1, 'title/title', { text: '组合 · binance/perp · paper', source: 'auto' })];
  expect(planTitleWrite(HEADER, { strategyName: '组合' }, events)).toBeUndefined();
});

it('replaces a changed automatic title with a new automatic event', () => {
  const events = [ev(1, 'title/title', { text: '旧组合 · binance/perp · paper', source: 'auto' })];
  expect(planTitleWrite(HEADER, { strategyName: '新组合' }, events)).toMatchObject({ data: { text: '新组合 · binance/perp · paper', source: 'auto' } });
});

it('returns undefined for an empty log with no title only through latestTitle', () => {
  expect(latestTitle([])).toBeUndefined();
});
