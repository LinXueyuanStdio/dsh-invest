import { expect, test } from 'vitest';
import { PersistenceError } from '../src/contract.ts';

test('carries a closed error code and a code-prefixed message', () => {
  const error = new PersistenceError('closed');
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe('PersistenceError');
  expect(error.code).toBe('closed');
  expect(error.message).toBe('closed');

  const detailed = new PersistenceError('io', 'disk full');
  expect(detailed.message).toBe('io: disk full');
});
