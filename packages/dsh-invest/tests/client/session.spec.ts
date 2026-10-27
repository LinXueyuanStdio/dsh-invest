/**
 * 会话 id 持有者:请求头必须在**调用时**读它。
 *
 * 这里钉的是三条:合法值进出、非法值当作没有、`withSessionHeader` 不写空头。
 * 跨标签页隔离靠的是「每个页面一份模块实例」,不是这个模块的代码。
 * @module tests/client/session
 */

import { afterEach, describe, expect, test } from 'vitest';
import {
  getSessionId,
  setRequestLocale,
  setSessionId,
  withSessionHeader,
} from '../../src/client/session.ts';
import { LOCALE_HEADER, SESSION_HEADER } from '../../src/shared/session.ts';

afterEach(() => {
  setSessionId(undefined);
  setRequestLocale(undefined);
});

describe('setSessionId / getSessionId', () => {
  test('收下非空字符串', () => {
    setSessionId('session-a');
    expect(getSessionId()).toBe('session-a');
    setSessionId(' session-b ');
    expect(getSessionId()).toBe(' session-b ');
  });

  test('非字符串/空白都当作没有会话', () => {
    for (const value of [undefined, null, 1, {}, '']) {
      setSessionId('session-a');
      setSessionId(value);
      expect(getSessionId(), String(value)).toBeUndefined();
    }
    setSessionId('   ');
    expect(getSessionId()).toBeUndefined();
  });
});

describe('withSessionHeader', () => {
  test('没有会话时原样返回(不写空头)', () => {
    const headers = { 'content-type': 'application/json' };
    expect(withSessionHeader(headers)).toBe(headers);
    expect(withSessionHeader()).toEqual({});
  });

  test('有会话时补上会话头,且不改原对象', () => {
    const headers = { 'x-dsh-invest-epoch': '3' };
    setSessionId('session-a');
    expect(withSessionHeader(headers)).toEqual({
      'x-dsh-invest-epoch': '3',
      [SESSION_HEADER]: 'session-a',
    });
    expect(headers).toEqual({ 'x-dsh-invest-epoch': '3' });
  });

  test('语言也随请求带出去:Host 的审批面板靠它只出一种语言', () => {
    setRequestLocale('zh-CN');
    // 没有会话 id 也要带语言:审批可能发生在会话头还没到的第一帧。
    expect(withSessionHeader()).toEqual({ [LOCALE_HEADER]: 'zh-CN' });
    setSessionId('session-a');
    expect(withSessionHeader()).toEqual({
      [SESSION_HEADER]: 'session-a',
      [LOCALE_HEADER]: 'zh-CN',
    });
    setRequestLocale(undefined);
    expect(withSessionHeader()).toEqual({ [SESSION_HEADER]: 'session-a' });
  });

  test('空白/非字符串语言不写头', () => {
    for (const value of [undefined, null, 1, {}, '', '   ']) {
      setRequestLocale(value);
      expect(withSessionHeader()).toEqual({});
    }
  });
});
