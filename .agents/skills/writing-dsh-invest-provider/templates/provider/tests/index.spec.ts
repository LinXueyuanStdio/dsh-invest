import { expect, it, vi } from 'vitest';
import type { InvestHostCtx, VenueManifest } from 'dsh-invest';
import { apply, name } from '../src/index.ts';

it('apply 注册本包的 venue，卸载时撤销注册', () => {
  const dispose = vi.fn();
  const provideVenues = vi.fn((_venues: readonly VenueManifest[]) => dispose);
  const cleanups: Array<() => void> = [];
  apply({
    invest: { provideVenues },
    effect(start: () => void | (() => void)) {
      const stop = start();
      if (stop) cleanups.push(stop);
    },
  } as unknown as InvestHostCtx);

  expect(provideVenues).toHaveBeenCalledTimes(1);
  const venues = provideVenues.mock.calls[0]![0];
  expect(venues.length).toBeGreaterThan(0);
  for (const venue of venues) expect(venue.plugin).toBe(name);
  expect(dispose).not.toHaveBeenCalled();
  for (const stop of cleanups.reverse()) stop();
  expect(dispose).toHaveBeenCalledTimes(1);
});
