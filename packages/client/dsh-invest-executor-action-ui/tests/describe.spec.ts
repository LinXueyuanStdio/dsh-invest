import { expect, it } from 'vitest';
import { executorTargetLabel } from '../src/describe.ts';
import { translatorFor } from '../src/i18n.ts';

const t = translatorFor('zh');
const target = (patch: Record<string, string> = {}) => ({
  kind: 'executor' as const,
  executorId: 'paper:binance:usdm',
  accountId: 'a-perp',
  ...patch,
});

it('有显式 mode 时用 mode，不把 testnet 说成模拟或实盘', () => {
  expect(executorTargetLabel(t, target({ mode: 'testnet' }))).toContain('测试网');
  expect(executorTargetLabel(t, target({ mode: 'live' }))).toContain('实盘');
  expect(executorTargetLabel(t, target({ mode: 'paper' }))).toContain('模拟');
});

it('有显式 pluginId/kindLabel 时不再拆 executorId', () => {
  expect(executorTargetLabel(t, target({ pluginId: 'longbridge', kindLabel: 'hk', mode: 'live' }))).toContain('Longbridge');
});

it('旧事件没有字段时按 id 兜底', () => {
  expect(executorTargetLabel(t, { kind: 'executor', executorId: 'live:longbridge:stock', accountId: 'a' })).toContain('实盘');
});
