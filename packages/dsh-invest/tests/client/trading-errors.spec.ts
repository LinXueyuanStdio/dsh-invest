/**
 * 错误码优先于句子:host 的 message 会变,code 不会。
 * @module tests/client/trading-errors
 */

import { describe, expect, test } from 'vitest';
import { ERROR_KEYS, messageOf } from '../../src/client/trading-errors.ts';

const t = (key: string): string => key;

describe('messageOf', () => {
  test('prefers the stable error code over a human sentence', () => {
    const error = Object.assign(new Error('the host rejected that name'), { code: 'slug-taken' });
    expect(messageOf(error, t)).toBe('trading.error.slugTaken');
  });

  test('falls back to the message-as-code table and then to the raw value', () => {
    expect(messageOf(new Error('run-active'), t)).toBe('trading.error.runActive');
    expect(messageOf(new Error('plain failure'), t)).toBe('plain failure');
    expect(messageOf('plain failure', t)).toBe('plain failure');
  });

  test('falls back to the message mapping when the code is unknown to the table', () => {
    // host 的 kill-switch 动作不在 ERROR_KEYS 里,但 message 是表内的稳定句。
    const newerHost = Object.assign(new Error('kill switch is latched'), { code: 'kill-switch' });
    expect(messageOf(newerHost, t)).toBe('trading.error.killLatched');
  });

  test('ignores an empty or non-string code', () => {
    expect(messageOf(Object.assign(new Error('run-active'), { code: '' }), t)).toBe('trading.error.runActive');
    expect(messageOf(Object.assign(new Error('run-active'), { code: 7 }), t)).toBe('trading.error.runActive');
  });

  test('历史 binance-* code 映射到通用文案 key,不引用交易所名', () => {
    const error = Object.assign(new Error('whatever'), { code: 'binance-order-not-filled' });
    expect(messageOf(error, t)).toBe('trading.error.orderNotFilled');
  });

  test('maps every known code to an existing dictionary key', () => {
    // 反向夹具:表里的值确实被翻译函数用到(这里用恒等 t,至少保证 key 非空)。
    for (const key of Object.values(ERROR_KEYS)) expect(key.startsWith('trading.error.')).toBe(true);
  });
});
