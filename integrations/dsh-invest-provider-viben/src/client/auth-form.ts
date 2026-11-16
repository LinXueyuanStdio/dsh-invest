/**
 * 登录 / 注册表单的**纯逻辑**:校验、密码强度、错误码→字典 key。
 *
 * 单独放一个文件是为了能不起 DOM 就测:表单组件只负责把这里的结果画出来。
 * 规则与上游一致(用户名 3–30 位、密码至少 8 位、邮箱格式),但**不**复制上游的
 * 保留字列表 —— 那属于服务端协议,冲突时以服务端错误为准。
 *
 * @module dsh-invest-provider-viben/client/auth-form
 */

/** 两种模式。 */
export type AuthMode = 'signIn' | 'signUp';

/** 表单字段。 */
export type AuthField = 'email' | 'password' | 'username' | 'displayName';

/** 一个字段的错误码(不是文案:文案在字典里)。 */
export type AuthFieldCode =
  | 'emailRequired'
  | 'emailInvalid'
  | 'passwordRequired'
  | 'passwordShort'
  | 'usernameInvalid'
  | 'displayNameLong';

/** 字段 → 错误码。 */
export type AuthErrors = Partial<Record<AuthField, AuthFieldCode>>;

/** 表单值(原样,校验时再 trim)。 */
export interface AuthValues {
  readonly email: string;
  readonly password: string;
  readonly username: string;
  readonly displayName: string;
}

/** 用户名规则:字母或下划线开头,3–30 位,可含数字、下划线、连字符。 */
export const USERNAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]{2,29}$/;

/** 密码下限(与上游一致)。 */
export const PASSWORD_MIN_LENGTH = 8;

/** 显示名上限(与上游一致)。 */
export const DISPLAY_NAME_MAX_LENGTH = 100;

/** 错误码 → 字典 key。 */
export const AUTH_ERROR_KEYS: Record<AuthFieldCode, string> = {
  emailRequired: 'auth.error.emailRequired',
  emailInvalid: 'auth.error.emailInvalid',
  passwordRequired: 'auth.error.passwordRequired',
  passwordShort: 'auth.error.passwordShort',
  usernameInvalid: 'auth.error.usernameInvalid',
  displayNameLong: 'auth.error.displayNameLong',
};

/**
 * 邮箱格式:只做「像邮箱」的检查,真正的判定交给上游。
 * @param value - 原值。
 * @returns 是否像邮箱。
 */
export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/**
 * 密码强度(0 = 空)。
 *
 * 只看**可观察的特征**(长度与字符种类),不猜用户意图;3 档足以给提示。
 * @param value - 密码。
 * @returns 0–3。
 */
export function passwordScore(value: string): 0 | 1 | 2 | 3 {
  if (value === '') return 0;
  if (value.length < PASSWORD_MIN_LENGTH) return 1;
  let variety = 0;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) variety += 1;
  if (/\d/.test(value)) variety += 1;
  if (/[^A-Za-z0-9]/.test(value)) variety += 1;
  // 长度够长本身就是强度(12 位以上的口令不必再靠字符种类凑)。
  if (value.length >= 12) return 3;
  if (variety >= 2) return 3;
  if (variety === 1) return 2;
  return 1;
}

/**
 * 校验一次提交。
 * @param mode - 登录或注册。
 * @param values - 表单值。
 * @returns 每个出错字段的错误码;空对象表示可以提交。
 */
export function validate(mode: AuthMode, values: AuthValues): AuthErrors {
  const errors: AuthErrors = {};
  const email = values.email.trim();
  if (email === '') errors.email = 'emailRequired';
  else if (!isEmail(email)) errors.email = 'emailInvalid';

  const password = values.password;
  if (password === '') errors.password = 'passwordRequired';
  else if (mode === 'signUp' && password.length < PASSWORD_MIN_LENGTH) errors.password = 'passwordShort';

  if (mode === 'signUp') {
    if (!USERNAME_PATTERN.test(values.username.trim())) errors.username = 'usernameInvalid';
    if (values.displayName.trim().length > DISPLAY_NAME_MAX_LENGTH) errors.displayName = 'displayNameLong';
  }
  return errors;
}

/**
 * 有没有错误。
 * @param errors - 校验结果。
 * @returns 至少一个字段出错时为 true。
 */
export function hasErrors(errors: AuthErrors): boolean {
  return Object.keys(errors).length > 0;
}
