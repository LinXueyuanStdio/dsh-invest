import { expect, it } from 'vitest';
import { executorIdOf, modeOfExecutorId, parseExecutorId } from '../../../src/shared/trading/executor-id.ts';

it('拆三段与四段 id，marketType 保留内部冒号', () => {
  expect(parseExecutorId('live:binance:spot')).toEqual({ mode: 'live', venue: 'binance', marketType: 'spot' });
  expect(parseExecutorId('paper:binance:spot:1d')).toEqual({ mode: 'paper', venue: 'binance', marketType: 'spot:1d' });
  expect(parseExecutorId('paper:ccxt.okx:linear-usdt')).toEqual({ mode: 'paper', venue: 'ccxt.okx', marketType: 'linear-usdt' });
});

it('不把账户 id 与裸 venue 当执行器 id', () => {
  expect(parseExecutorId('paper:es_abc123')).toEqual({ mode: 'paper', venue: 'es_abc123' });
  expect(parseExecutorId('binance')).toEqual({ venue: 'binance' });
  expect(parseExecutorId(' quote:binance ')).toEqual({ venue: 'quote:binance' });
});

it('构造与解析互逆', () => {
  expect(parseExecutorId(executorIdOf('testnet', 'ccxt.okx', 'linear-usdt')))
    .toEqual({ mode: 'testnet', venue: 'ccxt.okx', marketType: 'linear-usdt' });
  expect(modeOfExecutorId('paper:binance:spot:1d')).toBe('paper');
  expect(modeOfExecutorId('quote:binance')).toBeUndefined();
});
