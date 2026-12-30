import { expect, it } from 'vitest';
import { number } from '../src/data.ts';

it('accepts broker decimals and exponents but rejects malformed numeric fields', () => {
  expect([' 12. ', '-.25', '+2.5e-2', '3E+1', '0', 0].map(number)).toEqual([12, -0.25, 0.025, 30, 0, 0]);
  for (const value of ['.', '1.2.3', '0x11', '1e', '1e999', '0'.repeat(100_000) + 'x']) {
    expect(() => number(value)).toThrow('invalid number');
  }
});
