import { describe, expect, test } from 'vitest';
import { parseExecutorId, venueOfExecutorId } from '../../src/shared/trading/executor-id.ts';

describe('venueOfExecutorId', () => {
  test('执行器 id 取模式后的 venue 段', () => {
    expect(venueOfExecutorId('paper:binance:spot')).toBe('binance');
    expect(venueOfExecutorId('live:longbridge:stock')).toBe('longbridge');
    expect(venueOfExecutorId('paper:binance:spot:1d')).toBe('binance');
  });

  test('旧两段账户 id 的首段就是 venue', () => {
    expect(venueOfExecutorId('binance:spot')).toBe('binance');
  });

  test('裸 venue 原样返回，认不出时空串', () => {
    expect(venueOfExecutorId('binance')).toBe('binance');
    expect(venueOfExecutorId('  ')).toBe('');
  });

  test('marketType 自带冒号时不被截断', () => {
    expect(parseExecutorId('paper:binance:spot:1d').marketType).toBe('spot:1d');
  });
});
