import { expect, test } from 'vitest';
import * as format from '../src/index.ts';

test('the skeleton package loads through its own Vitest project', () => {
  expect(format).toBeTypeOf('object');
});
