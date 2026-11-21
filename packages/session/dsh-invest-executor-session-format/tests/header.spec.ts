import { expect, test } from 'vitest';
import { assertHeaderSequence, parseExecutorSessionHeader } from '../src/header.ts';
import { resolveClockSchedule, resolveSessionClock } from '../src/clock.ts';

const valid = () => ({
  type: 'executor-session',
  version: 1,
  executorSessionId: 'es_1',
  createdAt: 1762596180000,
  origin: 'agent',
  clock: { schedule: { kind: 'every', everyMs: 60_000 } },
  compose: {
    executors: [{
      executorId: 'paper:binance:usdm',
      pluginId: 'binance',
      kind: 'perp',
      mode: 'paper',
      accountId: 'acc-1',
      venue: 'binance',
      accountRef: 'vault:binance-paper-01',
    }],
  },
  risk: { mode: 'human-approval', limits: { maxNotional: 30000 } },
});

test('accepts a header with compose.executors and a frozen clock schedule', () => {
  const header = parseExecutorSessionHeader(valid());
  expect(header.compose.executors).toHaveLength(1);
  expect(header.clock).toEqual({ schedule: { kind: 'every', everyMs: 60_000 } });
  expect(Object.isFrozen(header.compose.executors)).toBe(true);
  expect(Object.isFrozen(header.clock)).toBe(true);
  expect(Object.isFrozen(header.clock.schedule)).toBe(true);
});

test('accepts testnet and rejects an unknown execution mode', () => {
  const testnet = parseExecutorSessionHeader({
    ...valid(),
    compose: { executors: [{ ...valid().compose.executors[0], mode: 'testnet' }] },
  });
  expect(testnet.compose.executors[0]?.mode).toBe('testnet');
  expect(() => parseExecutorSessionHeader({
    ...valid(),
    compose: { executors: [{ ...valid().compose.executors[0], mode: 'sandbox' }] },
  })).toThrow('must be paper, live, testnet or backtest');
});

test('accepts every, cron and rrule schedules without parsing recurrence', () => {
  const cron = parseExecutorSessionHeader({
    ...valid(),
    clock: { schedule: { kind: 'cron', expression: '*/5 * * * *', timeZone: 'Asia/Shanghai' } },
  });
  expect(cron.clock.schedule).toEqual({
    kind: 'cron', expression: '*/5 * * * *', timeZone: 'Asia/Shanghai',
  });

  const rrule = parseExecutorSessionHeader({
    ...valid(),
    clock: { schedule: { kind: 'rrule', rrule: 'FREQ=MINUTELY;INTERVAL=5' } },
  });
  expect(rrule.clock.schedule).toEqual({ kind: 'rrule', rrule: 'FREQ=MINUTELY;INTERVAL=5' });

  expect(() => parseExecutorSessionHeader({
    ...valid(),
    clock: { schedule: { kind: 'cron', expression: 'not a cron', timeZone: 'UTC' } },
  })).not.toThrow();
});

test('rejects a missing or malformed clock instead of defaulting it', () => {
  const withoutClock = structuredClone(valid()) as Record<string, unknown>;
  delete withoutClock.clock;
  expect(() => parseExecutorSessionHeader(withoutClock)).toThrow('invalid-header');

  const withoutSchedule = structuredClone(valid()) as Record<string, unknown>;
  withoutSchedule.clock = {};
  expect(() => parseExecutorSessionHeader(withoutSchedule)).toThrow('invalid-header');

  expect(() => parseExecutorSessionHeader({
    ...valid(), clock: { schedule: { kind: 'every', everyMs: 0 } },
  })).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeader({
    ...valid(), clock: { schedule: { kind: 'every', everyMs: 1.5 } },
  })).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeader({
    ...valid(), clock: { schedule: { kind: 'cron', expression: '* * * * *' } },
  })).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeader({
    ...valid(), clock: { schedule: { kind: 'rrule', rrule: '' } },
  })).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeader({
    ...valid(), clock: { schedule: { kind: 'never' } },
  })).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeader({
    ...valid(), clock: { schedule: { kind: 'every', everyMs: 60_000, extra: 1 } },
  })).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeader({
    ...valid(), clock: { schedule: { kind: 'every', everyMs: 60_000 }, extra: 1 },
  })).toThrow('invalid-header');
});

test('defaults everyMs at creation but never at parse', () => {
  expect(resolveClockSchedule(undefined)).toEqual({ kind: 'every', everyMs: 5 * 60_000 });
  expect(Object.isFrozen(resolveClockSchedule(undefined))).toBe(true);
  expect(resolveClockSchedule({ kind: 'every', everyMs: 5_000 })).toEqual({
    kind: 'every',
    everyMs: 5_000,
  });
  expect(() => resolveClockSchedule({ kind: 'cron' })).toThrow('invalid-header');

  expect(resolveSessionClock(undefined)).toEqual({
    schedule: { kind: 'every', everyMs: 5 * 60_000 },
  });
  expect(Object.isFrozen(resolveSessionClock(undefined))).toBe(true);
  expect(resolveSessionClock({ schedule: { kind: 'every', everyMs: 5_000 } })).toEqual({
    schedule: { kind: 'every', everyMs: 5_000 },
  });
  expect(() => resolveSessionClock({})).toThrow('invalid-header');
  expect(() => resolveSessionClock({ schedule: { kind: 'cron' } })).toThrow('invalid-header');
});

test('rejects an empty executor set', () => {
  expect(() => parseExecutorSessionHeader({ ...valid(), compose: { executors: [] } })).toThrow(
    'missing-executors',
  );
});

test('rejects duplicate executor and account ids', () => {
  const duplicateExecutor = structuredClone(valid());
  duplicateExecutor.compose.executors.push({ ...duplicateExecutor.compose.executors[0]! });
  expect(() => parseExecutorSessionHeader(duplicateExecutor)).toThrow('invalid-header');

  const duplicateAccount = structuredClone(valid());
  duplicateAccount.compose.executors.push({
    ...duplicateAccount.compose.executors[0]!,
    executorId: 'paper:binance:spot',
  });
  expect(() => parseExecutorSessionHeader(duplicateAccount)).toThrow('invalid-header');
});

test('rejects secret material anywhere in the header', () => {
  expect(() => parseExecutorSessionHeader({ ...valid(), apiSecret: 'x' })).toThrow('secret-field');
  const nested = structuredClone(valid());
  (nested.compose.executors[0] as unknown as Record<string, unknown>).apiKey = 'x';
  expect(() => parseExecutorSessionHeader(nested)).toThrow('secret-field');
});

test('rejects unknown fields and non-JSON limits', () => {
  expect(() => parseExecutorSessionHeader({ ...valid(), title: 'nope' })).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeader({
    ...valid(),
    risk: { mode: 'x', limits: { fn: () => 1 } },
  })).toThrow('invalid-header');
});

test('returns a frozen detached header', () => {
  const input = valid();
  const header = parseExecutorSessionHeader(input);
  input.executorSessionId = 'mutated';
  (input.risk.limits as Record<string, unknown>).maxNotional = 1;
  input.clock.schedule.everyMs = 1;
  expect(header.executorSessionId).toBe('es_1');
  expect(header.risk.limits.maxNotional).toBe(30000);
  expect(header.clock.schedule).toEqual({ kind: 'every', everyMs: 60_000 });
  expect(Object.isFrozen(header)).toBe(true);
  expect(Object.isFrozen(header.risk.limits)).toBe(true);
});

test('assertHeaderSequence is callable on a parsed header', () => {
  expect(() => assertHeaderSequence(parseExecutorSessionHeader(valid()))).not.toThrow();
});
