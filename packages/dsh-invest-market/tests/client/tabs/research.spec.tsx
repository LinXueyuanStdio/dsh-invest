import { createElement } from 'react';
import { afterEach, expect, it } from 'vitest';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { ResearchPanel, Selected } from '../../../src/client/tabs/research.tsx';
import { framesData, type FakeData } from '../helpers/data.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted;
afterEach(() => mounted?.unmount());

function context(fake: FakeData) {
  return { data: fake.api, localeSource: createLocaleSource(), nonce: 0, active: true };
}

async function click(selector: string) {
  await flush(() => (mounted.query(selector) as HTMLButtonElement).click());
}

it('opens an article only on demand, releases the list and restores it on return', async () => {
  const fake = framesData({
    'market:news-by-category': { rows: [{ name: 'Headline', ref: 'article123', url: 'https://example.com/story' }] },
    'market:article': { rows: [{ name: 'Body', note: '<img src="blocked">' }] },
  });
  mounted = mount(createElement(Selected, { ctx: context(fake), view: 'headlines', params: {} }));
  await flush();
  expect(fake.liveOf('market:news-by-category')).toBe(1);
  expect(fake.callsOf('market:article')).toBe(0);
  await click('.dsh-invest-market-drill');
  expect(fake.liveOf('market:news-by-category')).toBe(0);
  expect(fake.liveOf('market:article')).toBe(1);
  expect(mounted.query('[data-research="article"] article p')?.textContent).toContain('<img src="blocked">');
  expect(mounted.query('img')).toBeNull();
  await click('.dsh-invest-market-text-button');
  expect(fake.liveOf('market:article')).toBe(0);
  expect(fake.liveOf('market:news-by-category')).toBe(1);
});

it('shows the selected disclosure with zero and missing weights kept distinct', async () => {
  const fake = framesData({
    'market:fund-stock-dates': { rows: [{ name: '2025-03-31', code: 'Q1' }] },
    'market:fund-stocks': { rows: [{ name: 'Stock', facts: [
      { zh: '占比', en: 'Weight', value: 0, format: 'percent' },
      { zh: '市值', en: 'Value', value: null, format: 'amount' },
    ] }] },
  });
  mounted = mount(createElement(ResearchPanel, { ctx: context(fake), view: 'stockDates', params: { fund: '110011.OF' } }));
  await flush();
  expect(fake.callsOf('market:fund-stocks')).toBe(0);
  await click('.dsh-invest-market-drill');
  expect(fake.liveOf('market:fund-stocks')).toBe(1);
  expect(mounted.query('dd')?.textContent).toBe('0.00%');
  expect(mounted.query('dl > div:last-child dd')?.textContent).toBe('—');
});
