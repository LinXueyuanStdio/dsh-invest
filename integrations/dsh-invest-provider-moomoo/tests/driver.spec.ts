import { expect, it } from 'vitest';
import { driver } from '../src/driver.ts';

it('leaves market selection to the bound US account', () => {
  expect(driver.ticker('AAPL')).toBe('AAPL');
  expect(() => driver.ticker('HK.00700')).toThrow();
});
