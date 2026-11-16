/**
 * 认证表单的纯逻辑:邮箱、用户名、密码强度与字段校验。
 */

import { describe, expect, it } from 'vitest';
import {
  hasErrors,
  isEmail,
  passwordScore,
  USERNAME_PATTERN,
  validate,
  type AuthValues,
} from '../../src/client/auth-form.ts';

/** 空表单。 */
function values(overrides: Partial<AuthValues> = {}): AuthValues {
  return { email: '', password: '', username: '', displayName: '', ...overrides };
}

describe('isEmail', () => {
  it('只认「像邮箱」的形状', () => {
    expect(isEmail('a@b.co')).toBe(true);
    expect(isEmail('  a@b.co  ')).toBe(true);
    expect(isEmail('a@b')).toBe(false);
    expect(isEmail('a b@c.d')).toBe(false);
    expect(isEmail('')).toBe(false);
  });
});

describe('USERNAME_PATTERN', () => {
  it('3–30 位,字母或下划线开头', () => {
    expect(USERNAME_PATTERN.test('abc')).toBe(true);
    expect(USERNAME_PATTERN.test('_ab')).toBe(true);
    expect(USERNAME_PATTERN.test('a-b_c9')).toBe(true);
    expect(USERNAME_PATTERN.test('ab')).toBe(false);
    expect(USERNAME_PATTERN.test('1abc')).toBe(false);
    expect(USERNAME_PATTERN.test('a'.repeat(31))).toBe(false);
    expect(USERNAME_PATTERN.test('中文名')).toBe(false);
  });
});

describe('passwordScore', () => {
  it('空密码是 0', () => {
    expect(passwordScore('')).toBe(0);
  });

  it('不足 8 位是弱,纯小写长密码是中', () => {
    expect(passwordScore('abc')).toBe(1);
    expect(passwordScore('abcdefgh')).toBe(1);
    expect(passwordScore('Abcdefgh')).toBe(2);
  });

  it('字符种类多或更长就是强', () => {
    expect(passwordScore('Abcdef12')).toBe(3);
    expect(passwordScore('abcdefghijkl')).toBe(3);
    expect(passwordScore('Abcdef1!')).toBe(3);
  });
});

describe('validate', () => {
  it('登录:邮箱与密码必填且邮箱要像邮箱', () => {
    expect(validate('signIn', values())).toEqual({ email: 'emailRequired', password: 'passwordRequired' });
    expect(validate('signIn', values({ email: 'nope', password: 'x' }))).toEqual({ email: 'emailInvalid' });
    expect(validate('signIn', values({ email: 'a@b.co', password: 'x' }))).toEqual({});
  });

  it('注册:用户名与密码长度也校验', () => {
    const errors = validate('signUp', values({ email: 'a@b.co', password: 'short', username: 'x' }));
    expect(errors).toEqual({ password: 'passwordShort', username: 'usernameInvalid' });
    expect(validate('signUp', values({
      email: 'a@b.co', password: 'abcdefgh', username: 'newbie',
    }))).toEqual({});
  });

  it('显示名可选,但太长要报错', () => {
    const base = { email: 'a@b.co', password: 'abcdefgh', username: 'newbie' };
    expect(validate('signUp', values(base))).toEqual({});
    expect(validate('signUp', values({ ...base, displayName: 'x'.repeat(101) }))).toEqual({ displayName: 'displayNameLong' });
  });

  it('hasErrors 只看有没有键', () => {
    expect(hasErrors({})).toBe(false);
    expect(hasErrors({ email: 'emailRequired' })).toBe(true);
  });
});
