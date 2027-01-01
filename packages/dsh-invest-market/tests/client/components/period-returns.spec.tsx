import { createElement } from 'react';
import { expect, it } from 'vitest';
import { CLOSES, CLOSE_SCENES } from '../../../src/shared/closing-prices.ts';
import { PeriodReturns, periodReturns } from '../../../src/client/components/period-returns.tsx';
import { fallbackTranslate } from '../../../src/client/i18n.ts';
import { framesData } from '../helpers/data.ts';
import { flush, mount } from '../helpers/kit.ts';

const instruments = [{ ticker: '510300', name: 'A' }, { ticker: '159915', name: 'B' }];
const points = Array.from({ length: 61 }, (_, i) => ({
  date: new Date(Date.UTC(2026, 7, i + 1)).toISOString().slice(0, 10), close: 100 + i,
}));
const line = { ticker: '510300', points };
const sample = { series: [line] };

it('aligns by ticker and date, with no invented prices for missing days or omitted groups', () => {
  expect(periodReturns(sample, instruments, 60)?.rows[0]?.change).toBeCloseTo(60);
  expect(periodReturns(sample, instruments, 60)?.rows[1]?.change).toBeUndefined();
  const data = { series: [{ ticker: '159915', points: points.filter((_, i) => i !== 57) }, line] };
  const result = periodReturns(data, instruments, 5)!;
  expect(result.start).toBe(points[55]!.date);
  expect(result.rows[0]?.change).toBeCloseTo(5 / 155 * 100);
  expect(result.rows[1]?.change).toBeUndefined();
  expect(periodReturns({ series: [{ ...line, points: points.slice(0, 5) }] }, instruments, 5)).toBeUndefined();
});

it('validates unique series and chronological daily closes', () => {
  for (const scene of CLOSE_SCENES) {
    expect(scene.validate!(sample)).toBe(true);
    expect(scene.validate!({ series: [line, line] })).not.toBe(true);
    expect(scene.validate!({ series: [{ ...line, points: points.slice().reverse() }] })).not.toBe(true);
    expect(scene.validate!({ series: [{ ...line, points: [{ date: '2026-01-01', close: 0 }] }] })).not.toBe(true);
  }
});

it('only subscribes while visible and expanded, switching periods without refetching', async () => {
  const fake = framesData({ [CLOSES.etf]: sample });
  const render = (active: boolean) => createElement(PeriodReturns, { page: { data: fake.api, nonce: 0, active },
    kind: 'etf', t: fallbackTranslate, instruments });
  const view = mount(render(true));
  const click = (s: string) => flush(() => (view.query(s) as HTMLButtonElement).click());
  try {
    expect(fake.calls()).toBe(0);
    await click('button[aria-expanded]');
    expect(view.text()).toContain('+14.29%');
    expect(view.text()).toContain('Insufficient data');
    await click('[data-days="60"]');
    expect(view.text()).toContain('+60.00%');
    expect(fake.callsOf(CLOSES.etf)).toBe(1);
    view.rerender(render(false));
    expect(fake.liveOf(CLOSES.etf)).toBe(0);
    view.rerender(render(true));
    expect(fake.liveOf(CLOSES.etf)).toBe(1);
    await click('button[aria-expanded]');
    expect(fake.liveOf(CLOSES.etf)).toBe(0);
  } finally {
    view.unmount();
  }
});

it('offers a configuration hint only after opening an unavailable scene', async () => {
  const fake = framesData({}, { errors: { [CLOSES.index]: { code: 'unconfigured' } } });
  const view = mount(createElement(PeriodReturns, { page: { data: fake.api, nonce: 0, active: true },
    kind: 'index', t: fallbackTranslate, instruments }));
  try {
    expect(view.query('[role="status"]')).toBeNull();
    await flush(() => (view.query('button[aria-expanded]') as HTMLElement).click());
    expect(view.query('[role="status"]')?.textContent).toBe(fallbackTranslate('state.unconfiguredHint'));
    expect(view.queryAll('svg[role=img]')).toHaveLength(0);
  } finally {
    view.unmount();
  }
});
