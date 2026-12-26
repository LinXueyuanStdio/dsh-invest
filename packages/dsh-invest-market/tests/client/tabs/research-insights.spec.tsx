import { createElement } from 'react';
import { afterEach, expect, it } from 'vitest';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { ResearchPanel, Options } from '../../../src/client/tabs/research.tsx';
import { framesData } from '../helpers/data.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let view: Mounted;
afterEach(() => view?.unmount());

function context(data: ReturnType<typeof framesData>['api']) {
  return { data, localeSource: createLocaleSource(), nonce: 0, active: true };
}

async function click(selector: string) {
  await flush(() => (view.query(selector) as HTMLElement).click());
}

it('compares matching periods in percentage points and keeps absent peers distinct from zero', async () => {
  const fact = (metric: string, value: number) => ({ zh: metric, en: metric, metric, value, format: 'percent' });
  const fake = framesData({ 'market:fund-returns': { rows: [
    { name: '1W', facts: [fact('return', 0)] },
    { name: '1Y', facts: [fact('return', -2), fact('peer', -4)] },
  ] } });
  view = mount(createElement(ResearchPanel, { ctx: context(fake.api), view: 'returns' }));
  await flush();
  expect(view.query('.dsh-invest-market-diff')?.textContent).toContain('+2.00');
  await click('.dsh-invest-market-periods button');
  expect(view.query('.dsh-invest-market-readout b')?.textContent).toBe('0.00%');
  expect(view.query('.dsh-invest-market-diff')).toBeNull();
  expect(fake.callsOf('market:fund-returns')).toBe(1);
});

it('filters the full basis sample locally, including zero and missing quotes', async () => {
  const fake = framesData({ 'market:futures-basis': { rows: [1, -2, 0, undefined].map((basis, i) => ({ name: 'B' + i, basis })) } });
  view = mount(createElement(ResearchPanel, { ctx: context(fake.api), view: 'basis' }));
  await flush();
  await click('button[data-direction="flat"]');
  expect(view.queryAll('strong').map(el => el.textContent)).toEqual(['B2']);
  await click('button[data-direction="missing"]');
  expect(view.queryAll('strong').map(el => el.textContent)).toEqual(['B3']);
  expect(fake.callsOf('market:futures-basis')).toBe(1);
});

it('sorts dated observations before paging and plots the complete chronological series', async () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ name: '2026-11-' + String(i + 1).padStart(2, '0'),
    facts: [{ zh: '净值', en: 'NAV', value: i, trend: true }] }));
  const fake = framesData({ 'market:fund-nav': { rows } });
  view = mount(createElement(ResearchPanel, { ctx: context(fake.api), view: 'navHistory' }));
  await flush();
  expect(view.query('strong')?.textContent).toBe('2026-11-30');
  expect(view.query('.dsh-invest-market-chart-price')?.getAttribute('points')?.split(' ')).toHaveLength(30);
  expect(rows[0]?.name).toBe('2026-11-01');
});

it('switches expiries locally and sums adjusted contracts at their strike', async () => {
  const months = ['2027-01', '2027-02'];
  const rows = months.flatMap(month => [2, 3, 4, 1].map((openInterest, i) => ({
    month, strike: i === 2 ? 3 : 2, type: i === 3 ? 'put' : 'call', openInterest,
    code: month + i, name: 'ETF', gamma: 0, theta: -0.1, vega: 0.1234,
  })));
  const fake = framesData({ 'instrument:option-chain': { underlying: '510050', month: months[0], months, rows } });
  view = mount(createElement(Options, { ...context(fake.api), activeId: 'options', categories: [], selectTab: () => undefined }));
  await flush();
  await click('[data-segment="chain"]');
  expect(view.query('.dsh-invest-market-interest')?.textContent).toContain('90.0%');
  expect(view.query('.dsh-invest-market-interest')?.textContent).toContain('2.0000');
  expect(view.text()).toContain('Gamma 0.0000');
  await click('.dsh-invest-market-contract-months button');
  await click('[data-month="2027-02"]');
  expect(view.query('caption')?.textContent).toContain('2027-02');
  expect(view.queryAll('details')).toHaveLength(4);
  expect(fake.callsOf('instrument:option-chain')).toBe(2);
});

it('shows an incomplete allocation as reported, without filling the missing weight', async () => {
  const facts = [50, 15, 0, null].map((value, i) => ({ zh: String(i), en: String(i), value, format: 'percent' }));
  const fake = framesData({ 'market:fund-allocation': { rows: [{ name: '—', facts }] } });
  view = mount(createElement(ResearchPanel, { ctx: context(fake.api), view: 'allocation' }));
  await flush();
  expect(view.query('.dsh-invest-market-allocation svg')?.textContent).toContain('65%');
  expect(view.queryAll('dd').map(node => node.textContent)).toEqual(['50.00%', '15.00%', '0.00%', '—']);
});

it('omits invalid contract intervals and retains the last trade date', async () => {
  const fake = framesData({ 'market:futures-main': { rows: [
    { name: 'A', listed: '2025-06-01', lastTrade: '2025-11-21' },
    { name: 'B', listed: '2026-01-01', lastTrade: '2025-11-21' },
  ] } });
  view = mount(createElement(ResearchPanel, { ctx: context(fake.api), view: 'main' }));
  await flush();
  expect(view.queryAll('.dsh-invest-market-timeline svg')).toHaveLength(1);
  expect(view.text()).toContain('2025-11-21');
});

it('plots daily candles from the earliest bar, taking extremes from highs and lows', async () => {
  const rows = ['2026-11-02', '2026-11-01'].map(name => ({ name, facts: [
    { metric: 'open', value: 10 }, { metric: 'high', value: 14 }, { metric: 'low', value: 4 },
    { trend: true, value: 9 }, { metric: 'volume', value: 0 },
  ].map(f => ({ ...f, zh: '价', en: 'Price' })) }));
  const fake = framesData({ 'market:futures-daily': { rows } });
  view = mount(createElement(ResearchPanel, { ctx: context(fake.api), view: 'futDay' }));
  await flush();
  expect(view.query('.dsh-invest-market-readout')?.textContent).toContain('High 14');
  expect(view.query('.dsh-invest-market-candles title')?.textContent).toContain('2026-11-01');
  expect(view.queryAll('.dsh-invest-market-candles g[data-direction=down]')).toHaveLength(2);
});
