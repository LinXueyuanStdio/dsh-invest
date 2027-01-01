import { codedError } from '../../shared/actions.ts';
import { optionalInteger, recordOf } from '../actions/inputs.ts';

export const pagination = {
  limit: { type: 'integer', minimum: 1, maximum: 500, default: 50 },
  cursor: { type: 'string', description: '上次返回的 nextCursor' },
};

export function cursorOffset(args: unknown) {
  const cursor = recordOf(args)?.cursor ?? '0';
  if (typeof cursor !== 'string' || !/^(0|[1-9]\d*)$/.test(cursor) || !Number.isSafeInteger(Number(cursor))) {
    throw codedError('bad-args', 'cursor 应为上次返回的 nextCursor');
  }
  return Number(cursor);
}

export function pageOf(args: unknown) {
  const limit = optionalInteger(args, 'limit', 1, 500) ?? 50;
  const start = cursorOffset(args);
  return <T>(rows: readonly T[]) => ({
    items: rows.slice(start, start + limit),
    total: rows.length,
    ...(start + limit < rows.length && { nextCursor: String(start + limit) }),
  });
}
