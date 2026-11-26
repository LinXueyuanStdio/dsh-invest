import { expect, test } from 'vitest';
import { parseExecutorSessionHeaderV2 } from '../../src/v2/header.ts';

const account = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  executorId: 'live:binance:spot',
  pluginId: 'binance',
  kind: 'spot',
  mode: 'live',
  venue: 'binance',
  accountId: 'a1',
  accountRef: 'vault:a1',
  instruments: ['BTCUSDT'],
  ...patch,
});

const header = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  v: 2,
  kind: 'header',
  sessionId: 'exs_1',
  seq: 0,
  createdAt: 1,
  by: 'human:lxy',
  timezone: 'Asia/Shanghai',
  restore: 'auto',
  agents: ['s1', 's2'],
  accounts: [account()],
  policies: { approval: { version: 1, value: { mode: 'policy' } } },
  generation: 1,
  ...patch,
});

const codeOf = (value: unknown): unknown => {
  try {
    parseExecutorSessionHeaderV2(value);
    return undefined;
  } catch (error) {
    return (error as { code?: unknown }).code;
  }
};

test('parses agents/accounts/policies', () => {
  const parsed = parseExecutorSessionHeaderV2(header());
  expect(parsed.v).toBe(2);
  expect(parsed.kind).toBe('header');
  expect(parsed.sessionId).toBe('exs_1');
  expect(parsed.seq).toBe(0);
  expect(parsed.agents).toEqual(['s1', 's2']);
  expect(parsed.accounts).toEqual([account()]);
  expect(parsed.policies).toEqual({ approval: { version: 1, value: { mode: 'policy' } } });
  expect(parsed.strategy).toBeUndefined();
  expect(parsed.generation).toBe(1);
});

test('accepts manual restore and a full strategy ref', () => {
  const parsed = parseExecutorSessionHeaderV2(header({
    restore: 'manual',
    strategy: { strategyId: 'st_btc', revision: 0, digest: 'sha256:abc' },
  }));
  expect(parsed.restore).toBe('manual');
  expect(parsed.strategy).toEqual({ strategyId: 'st_btc', revision: 0, digest: 'sha256:abc' });
});

test('rejects a v1 header as legacy-format', () => {
  expect(() => parseExecutorSessionHeaderV2({ type: 'executor-session', version: 1 } as never)).toThrow(
    'legacy-format',
  );
  expect(() => parseExecutorSessionHeaderV2({
    type: 'executor-session', version: 1, executorSessionId: 'exs_1', createdAt: 1,
  } as never)).toThrow('legacy-format');
  expect(codeOf({ type: 'executor-session', version: 1 })).toBe('legacy-format');
  expect(codeOf({ version: 1 })).toBe('legacy-format');
});

test('a v2 marker wins over a stray v1 discriminator', () => {
  expect(() => parseExecutorSessionHeaderV2(header({ type: 'executor-session' }))).toThrow('invalid-header');
  expect(codeOf(header({ type: 'executor-session' }))).toBe('invalid-header');
});

test('requires a v2 header with seq 0 and an exact key set', () => {
  expect(() => parseExecutorSessionHeaderV2(null)).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeaderV2([])).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeaderV2('header')).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeaderV2(header({ v: 1 }))).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeaderV2(header({ v: '2' }))).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeaderV2(header({ kind: 'event' }))).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeaderV2(header({ seq: 1 }))).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeaderV2(header({ extra: true }))).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeaderV2(header({ restore: 'never' }))).toThrow('invalid-header');
  const missing = header();
  delete missing['generation'];
  expect(() => parseExecutorSessionHeaderV2(missing)).toThrow('invalid-header');
});

test('requires non-empty identity fields', () => {
  expect(() => parseExecutorSessionHeaderV2(header({ sessionId: '' }))).toThrow('sessionId');
  expect(() => parseExecutorSessionHeaderV2(header({ by: '' }))).toThrow('by');
  expect(() => parseExecutorSessionHeaderV2(header({ timezone: '' }))).toThrow('timezone');
  expect(() => parseExecutorSessionHeaderV2(header({ createdAt: -1 }))).toThrow('createdAt');
  expect(() => parseExecutorSessionHeaderV2(header({ createdAt: 1.5 }))).toThrow('createdAt');
  expect(() => parseExecutorSessionHeaderV2(header({ generation: 0 }))).toThrow('generation');
  expect(() => parseExecutorSessionHeaderV2(header({ generation: 1.5 }))).toThrow('generation');
});

test('allows empty agents but rejects non-strings and duplicates', () => {
  expect(parseExecutorSessionHeaderV2(header({ agents: [] })).agents).toEqual([]);
  expect(() => parseExecutorSessionHeaderV2(header({ agents: 's1' }))).toThrow('agents');
  expect(() => parseExecutorSessionHeaderV2(header({ agents: ['s1', 's1'] }))).toThrow('duplicate');
  expect(() => parseExecutorSessionHeaderV2(header({ agents: [''] }))).toThrow('agents');
});

test('requires unique executorId and accountId across accounts', () => {
  expect(() => parseExecutorSessionHeaderV2(header({
    accounts: [account(), account({ accountId: 'a2' })],
  }))).toThrow('duplicate executorId');
  expect(() => parseExecutorSessionHeaderV2(header({
    accounts: [account(), account({ executorId: 'paper:binance:spot' })],
  }))).toThrow('duplicate accountId');
  const second = account({
    executorId: 'paper:binance:spot', mode: 'paper', accountId: 'a2', accountRef: 'paper:a2',
    instruments: ['ETHUSDT'],
  });
  expect(parseExecutorSessionHeaderV2(header({ accounts: [account(), second] })).accounts).toHaveLength(2);
});

test('validates composed accounts but leaves cardinality to session creation', () => {
  expect(parseExecutorSessionHeaderV2(header({ accounts: [] })).accounts).toEqual([]);
  expect(parseExecutorSessionHeaderV2(header({
    accounts: [account({ instruments: [] })],
  })).accounts[0]?.instruments).toEqual([]);
  expect(() => parseExecutorSessionHeaderV2(header({ accounts: {} }))).toThrow('accounts');
  expect(() => parseExecutorSessionHeaderV2(header({ accounts: [{ ...account(), mode: 'real' }] }))).toThrow('mode');
  expect(() => parseExecutorSessionHeaderV2(header({ accounts: [{ ...account(), extra: 1 }] }))).toThrow('unknown');
  expect(() => parseExecutorSessionHeaderV2(header({ accounts: [account({ instruments: 'BTCUSDT' })] }))).toThrow('instruments');
  expect(() => parseExecutorSessionHeaderV2(header({
    accounts: [account({ instruments: ['BTCUSDT', 'BTCUSDT'] })],
  }))).toThrow('duplicate');
  const missing = account();
  delete missing['accountRef'];
  expect(() => parseExecutorSessionHeaderV2(header({ accounts: [missing] }))).toThrow('accountRef');
});

test('carries paper birth facts on accounts', () => {
  const parsed = parseExecutorSessionHeaderV2(header({
    accounts: [account({ mode: 'paper', initialCash: 2500, leverage: 3 })],
  }));
  // 出生事实跟着账户走；JSON 往返之后语义不变（它们是日志里的历史值）。
  expect(parsed.accounts[0]).toMatchObject({ initialCash: 2500, leverage: 3 });
  const roundtrip = parseExecutorSessionHeaderV2(JSON.parse(JSON.stringify(parsed)) as unknown);
  expect(roundtrip).toEqual(parsed);
  expect(roundtrip.accounts[0]?.initialCash).toBe(2500);
  expect(roundtrip.accounts[0]?.leverage).toBe(3);
  expect(Object.isFrozen(roundtrip.accounts[0])).toBe(true);

  // 缺省就是没有这两个键，而不是 undefined 值 —— 严格键集合对两者都要一致。
  const plain = parseExecutorSessionHeaderV2(header());
  expect('initialCash' in (plain.accounts[0] ?? {})).toBe(false);
  expect('leverage' in (plain.accounts[0] ?? {})).toBe(false);

  // 0 起始现金与 1 倍杠杆是合法值（0 现金 = 只观察、不下单的纸面账户）。
  expect(parseExecutorSessionHeaderV2(header({
    accounts: [account({ initialCash: 0, leverage: 1 })],
  })).accounts[0]).toMatchObject({ initialCash: 0, leverage: 1 });
});

test('rejects invalid paper birth facts', () => {
  for (const initialCash of [-1, Number.NaN, Number.POSITIVE_INFINITY, '100']) {
    expect(() => parseExecutorSessionHeaderV2(header({
      accounts: [account({ initialCash })],
    }))).toThrow('initialCash');
  }
  for (const leverage of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, '2']) {
    expect(() => parseExecutorSessionHeaderV2(header({
      accounts: [account({ leverage })],
    }))).toThrow('leverage');
  }
});

test('validates policy versions and JSON values', () => {
  expect(() => parseExecutorSessionHeaderV2(header({ policies: [] }))).toThrow('policies');
  expect(() => parseExecutorSessionHeaderV2(header({ policies: { '': { version: 1, value: {} } } }))).toThrow('policies');
  expect(() => parseExecutorSessionHeaderV2(header({ policies: { risk: { version: 0, value: {} } } }))).toThrow('version');
  expect(() => parseExecutorSessionHeaderV2(header({ policies: { risk: { version: 1.5, value: {} } } }))).toThrow('version');
  expect(() => parseExecutorSessionHeaderV2(header({ policies: { risk: { version: 1 } } }))).toThrow('value');
  expect(() => parseExecutorSessionHeaderV2(header({ policies: { risk: { version: 1, value: {}, extra: 1 } } }))).toThrow('unknown');
  expect(() => parseExecutorSessionHeaderV2(header({ policies: { risk: { version: 1, value: { qty: Number.NaN } } } }))).toThrow('invalid-header');
  expect(parseExecutorSessionHeaderV2(header({ policies: { risk: { version: 2, value: { max: 1 } } } })).policies['risk']?.version).toBe(2);
});

test('rejects secret-named keys inside policies and values', () => {
  expect(() => parseExecutorSessionHeaderV2(header({
    policies: { risk: { version: 1, value: { apiKey: 'x' } } },
  }))).toThrow('secret-field');
  expect(() => parseExecutorSessionHeaderV2(header({
    policies: { risk: { version: 1, value: { nested: { authorization: 'Bearer x' } } } },
  }))).toThrow('secret-field');
  expect(() => parseExecutorSessionHeaderV2(header({
    policies: { credentials: { version: 1, value: {} } },
  }))).toThrow('secret-field');
  expect(() => parseExecutorSessionHeaderV2(header({ token: 'x' }))).toThrow('secret-field');
  expect(codeOf(header({ policies: { risk: { version: 1, value: { password: 'x' } } } }))).toBe('secret-field');
});

test('validates a required strategy ref', () => {
  expect(() => parseExecutorSessionHeaderV2(header({ strategy: null }))).toThrow('strategy');
  expect(() => parseExecutorSessionHeaderV2(header({ strategy: { revision: 0, digest: 'sha256:x' } }))).toThrow('strategyId');
  expect(() => parseExecutorSessionHeaderV2(header({ strategy: { strategyId: 'st', revision: -1, digest: 'sha256:x' } }))).toThrow('revision');
  expect(() => parseExecutorSessionHeaderV2(header({ strategy: { strategyId: 'st', revision: 0.5, digest: 'sha256:x' } }))).toThrow('revision');
  expect(() => parseExecutorSessionHeaderV2(header({ strategy: { strategyId: 'st', revision: 0 } }))).toThrow('digest');
  expect(() => parseExecutorSessionHeaderV2(header({ strategy: { strategyId: 'st', revision: 0, digest: '' } }))).toThrow('digest');
  expect(() => parseExecutorSessionHeaderV2(header({
    strategy: { strategyId: 'st', revision: 0, digest: 'sha256:x', extra: 1 },
  }))).toThrow('unknown');
  expect(parseExecutorSessionHeaderV2(header({
    strategy: { strategyId: 'st', revision: 3, digest: 'sha256:x' },
  })).strategy?.revision).toBe(3);
});

test('rejects arrays that cannot survive a JSON round-trip', () => {
  const sparse = ['s1', 's2'];
  sparse.length = 3;
  expect(() => parseExecutorSessionHeaderV2(header({ agents: sparse }))).toThrow('invalid-header');
  expect(() => parseExecutorSessionHeaderV2(header({ accounts: [account({ instruments: sparse })] }))).toThrow('invalid-header');
});

test('keeps a literal __proto__ policy without polluting the prototype', () => {
  const policies = JSON.parse(
    '{"risk":{"version":1,"value":{}},"__proto__":{"version":1,"value":{}}}',
  ) as Record<string, unknown>;
  const parsed = parseExecutorSessionHeaderV2(header({ policies }));
  expect(Object.getPrototypeOf(parsed.policies)).toBe(Object.prototype);
  expect(Object.prototype.hasOwnProperty.call(parsed.policies, '__proto__')).toBe(true);
});

test('reports invalid-header on .code', () => {
  expect(codeOf(header({ seq: 1 }))).toBe('invalid-header');
  expect(codeOf(header({ agents: 's1' }))).toBe('invalid-header');
});

test('freezes the result and detaches it from the input', () => {
  const agents = ['s1'];
  const instruments = ['BTCUSDT'];
  const policies = { approval: { version: 1, value: { mode: 'policy' } } };
  const parsed = parseExecutorSessionHeaderV2(header({
    agents,
    accounts: [account({ instruments })],
    policies,
    strategy: { strategyId: 'st', revision: 1, digest: 'sha256:x' },
  }));
  expect(Object.isFrozen(parsed)).toBe(true);
  expect(Object.isFrozen(parsed.agents)).toBe(true);
  expect(Object.isFrozen(parsed.accounts)).toBe(true);
  expect(Object.isFrozen(parsed.accounts[0])).toBe(true);
  expect(Object.isFrozen(parsed.accounts[0]?.instruments)).toBe(true);
  expect(Object.isFrozen(parsed.strategy)).toBe(true);
  expect(Object.isFrozen(parsed.policies)).toBe(true);
  expect(Object.isFrozen(parsed.policies['approval'])).toBe(true);
  expect(Object.isFrozen(parsed.policies['approval']?.value)).toBe(true);

  agents.push('s2');
  instruments.push('ETHUSDT');
  (policies['approval'] as { version: number }).version = 9;
  (policies['approval'].value as { mode: string }).mode = 'always';
  expect(parsed.agents).toEqual(['s1']);
  expect(parsed.accounts[0]?.instruments).toEqual(['BTCUSDT']);
  expect(parsed.policies['approval']?.version).toBe(1);
  expect(parsed.policies['approval']?.value).toEqual({ mode: 'policy' });
});
