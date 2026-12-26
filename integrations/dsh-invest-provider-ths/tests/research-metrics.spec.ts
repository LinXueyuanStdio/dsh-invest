import { expect, it } from 'vitest';
import { research } from '../src/host/research.ts';
import { fundResearch } from '../src/host/fund-research.ts';
import { newsResearch } from '../src/host/news-research.ts';

it('keeps fee tiers, zero returns and peer ranks without manufacturing missing peer data', () => {
  const profile = research.fund({ item: [{ fund_name: 'Fund', fund_scale: 0, main_index_name: 'Index',
    rate_info: [{ rate_type: 'purchase', condition: '<100', standard_rate: '1%', discounted_rate: '0%' }] }] });
  expect(profile.rows[0]?.facts.map(f => f.value)).toEqual([0, 'Index', '1% → 0%']);
  const performance = fundResearch.returns({ item: [{ return_week: 0, peer_average_week: -1, rank_week: 2,
    rank_total_week: 30, return_now: 4 }] });
  expect(performance.rows[0]).toMatchObject({ name: '1W', facts: [{ value: 0 }, { value: -1 }, { value: '2 / 30' }] });
  expect(performance.rows.at(-1)).toMatchObject({ name: 'ALL', facts: [{ value: 4 }] });
});

it('converts fractional margins but preserves percentage-point basis rates', () => {
  expect(research.contracts({ item: [{ name: 'A', margin_rate: 0.12 }] }).rows[0])
    .toMatchObject({ facts: [{ value: 12, format: 'percent' }] });
  expect(research.basis({ item: [{ name: 'A', close_basis_rate: 2.84 }] }).rows[0])
    .toMatchObject({ facts: expect.arrayContaining([expect.objectContaining({ value: 2.84, format: 'percent' })]) });
});

it('preserves topic context, source tags and article attribution', () => {
  expect(research.topics({ items: [{ title: 'A', pin_label: 'B', source_created_at: '2026-12-25' }] }).rows[0])
    .toMatchObject({ code: 'B', date: '2026-12-25' });
  expect(newsResearch.headlines({ items: [{ title: 'Story', summary: 'Story', tags: [{ name: 'Sector' }] }] }).rows[0])
    .toMatchObject({ code: 'Sector', note: undefined });
  expect(newsResearch.article({ source: 'Source', author: 'Author' }).rows[0]?.code).toBe('Source · Author');
});
