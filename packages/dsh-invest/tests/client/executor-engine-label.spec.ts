import { expect, it } from 'vitest';
import { executorEngineLabel } from '../../src/client/components/session-workspace.tsx';

const DICT: Record<string, string> = {
  'trading.provider.name.okx': 'OKX',
  'trading.provider.name.longbridge': '长桥',
  'trading.provider.name.paper': 'Paper',
};
const t = (key: string): string => DICT[key] ?? key;

const account = (patch: Partial<{ venue: string; mode: 'paper' | 'testnet' | 'live'; executorId: string }> = {}) => ({
  accountId: 'a1',
  executorId: 'live:ccxt.okx:spot',
  label: '账户',
  mode: 'live' as const,
  venue: 'ccxt.okx',
  equity: null,
  currency: null,
  ...patch,
});

it('用账户的 venue 查展示名，聚合器取命名空间最后一段', () => {
  expect(executorEngineLabel(t, account())).toBe('OKX');
  expect(executorEngineLabel(t, account({ venue: 'longbridge', executorId: 'live:longbridge:stock' }))).toBe('长桥');
});

it('paper 账户不看 venue', () => {
  expect(executorEngineLabel(t, account({ mode: 'paper', venue: 'binance' }))).toBe('Paper');
  expect(executorEngineLabel(t, undefined)).toBeUndefined();
});
