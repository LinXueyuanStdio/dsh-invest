import { describe, expect, test } from 'vitest';
import {
  clampEquityDomain,
  equityTimeDomain,
  equityTimeTicks,
  nextEquityViewport,
  panEquityDomain,
  shouldLoadOlder,
  zoomEquityDomain,
} from '../../src/client/chart/equity-chart.ts';

const DATA = { from: 0, to: 1_000_000 };

describe('equityTimeDomain', () => {
  test('uses the first and last finite timestamps', () => {
    expect(equityTimeDomain([{ at: 20, equity: 2 }, { at: 10, equity: 1 }])).toEqual({ from: 10, to: 20 });
    expect(equityTimeDomain([])).toBeUndefined();
    expect(equityTimeDomain([{ at: Number.NaN, equity: 1 }])).toBeUndefined();
  });
});

describe('nextEquityViewport', () => {
  test('keeps auto-fit when no viewport is pinned', () => {
    expect(nextEquityViewport(undefined, { from: 10, to: 20 }, { from: 5, to: 30 })).toBeUndefined();
  });

  test('follows a new latest point only when the viewport was at the right edge', () => {
    expect(nextEquityViewport({ from: 150, to: 200 }, { from: 100, to: 200 }, { from: 100, to: 300 }))
      .toEqual({ from: 250, to: 300 });
    expect(nextEquityViewport({ from: 120, to: 170 }, { from: 100, to: 200 }, { from: 100, to: 300 }))
      .toEqual({ from: 120, to: 170 });
  });

  test('refits when older points arrive and the viewport showed the whole old extent', () => {
    expect(nextEquityViewport({ from: 100, to: 200 }, { from: 100, to: 200 }, { from: 50, to: 200 })).toBeUndefined();
  });

  test('keeps a zoomed viewport when older points are prepended', () => {
    expect(nextEquityViewport({ from: 150, to: 200 }, { from: 100, to: 200 }, { from: 50, to: 200 }))
      .toEqual({ from: 150, to: 200 });
  });

  test('refits when the viewport covered everything and newer points arrive', () => {
    expect(nextEquityViewport({ from: 100, to: 200 }, { from: 100, to: 200 }, { from: 100, to: 300 })).toBeUndefined();
  });
});

describe('equity viewport helpers', () => {
  test('clamps a domain inside the data extent', () => {
    expect(clampEquityDomain({ from: -50, to: 50 }, DATA)).toEqual({ from: 0, to: 100 });
    expect(clampEquityDomain({ from: 800_000, to: 1_300_000 }, DATA)).toEqual({ from: 500_000, to: 1_000_000 });
  });

  test('pans inside the data extent without changing the span', () => {
    expect(panEquityDomain({ from: 400_000, to: 600_000 }, -350_000, DATA)).toEqual({ from: 50_000, to: 250_000 });
    expect(panEquityDomain({ from: 400_000, to: 600_000 }, 800_000, DATA)).toEqual({ from: 800_000, to: 1_000_000 });
  });

  test('zooms around the cursor and clamps to the data', () => {
    expect(zoomEquityDomain({ from: 0, to: 1_000_000 }, 0.5, 0.5, DATA)).toEqual({ from: 250_000, to: 750_000 });
    expect(zoomEquityDomain({ from: 250_000, to: 750_000 }, 0.5, 2, DATA)).toEqual({ from: 0, to: 1_000_000 });
  });

  test('asks for older points only when the viewport reaches the left edge', () => {
    expect(shouldLoadOlder({ from: 0, to: 200_000 }, DATA)).toBe(true);
    expect(shouldLoadOlder({ from: 20_000, to: 220_000 }, DATA)).toBe(true);
    expect(shouldLoadOlder({ from: 30_000, to: 250_000 }, DATA)).toBe(false);
  });
});

describe('equityTimeTicks', () => {
  test('aligns sub-day ticks to tidy steps and gives seconds on short runs', () => {
    const ticks = equityTimeTicks({ from: 0, to: 50_000 }, 4, 'zh');
    expect(ticks.map((tick) => tick.time)).toEqual([0, 15_000, 30_000, 45_000]);
    expect(ticks.every((tick) => /^\d{2}:\d{2}:\d{2}$/.test(tick.label))).toBe(true);
  });

  test('aligns multi-day ticks to local midnights and shows the date', () => {
    const from = new Date(2026, 0, 1).getTime();
    const to = new Date(2026, 0, 8).getTime();
    const ticks = equityTimeTicks({ from, to }, 4, 'en');
    expect(ticks.map((tick) => tick.time)).toEqual([
      from,
      new Date(2026, 0, 3).getTime(),
      new Date(2026, 0, 5).getTime(),
      new Date(2026, 0, 7).getTime(),
    ]);
    expect(ticks.every((tick) => /^\d{2}-\d{2} \d{2}:\d{2}$/.test(tick.label))).toBe(true);
  });
});
