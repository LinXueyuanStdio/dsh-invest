/**
 * 登录协议:Viben 的登录**与注册**。
 *
 * 首页只画头像与账号面板;面板里的认证界面由这里提供 —— 邮箱密码登录,以及
 * 创建账号(注册成功上游会直接给会话,所以不需要再登录一次)。
 *
 * 会话与密码都在 host 半处理(见 `src/host/routes.ts`),浏览器半只调本机的
 * `/dsh-invest-viben/login` 与 `/dsh-invest-viben/register`。
 *
 * 表单的校验/强度是纯函数(见 `auth-form.ts`),这里只负责渲染与提交;服务端错误
 * 落到表单顶部的一行,字段错误落到各自输入框下面。
 *
 * @module dsh-invest-provider-viben/client/account
 */

import {
  createElement,
  useCallback,
  useState,
  type ChangeEvent,
  type ComponentType,
  type FormEvent,
  type ReactElement,
} from 'react';
import { Eye, EyeOff, LogIn, UserPlus } from 'lucide-react';
import type {
  InvestHomeAccountProps,
  InvestHomeAccountProtocol,
  InvestHomeAccountSnapshot,
  InvestHomeUser,
} from 'dsh-invest-home/client/service';
import type { VibenSessionPayload, VibenUser } from '../shared/wire.ts';
import type { VibenApi } from './api.ts';
import {
  AUTH_ERROR_KEYS,
  hasErrors,
  passwordScore,
  validate,
  type AuthErrors,
  type AuthField,
  type AuthMode,
  type AuthValues,
} from './auth-form.ts';
import { errorText } from './errors.ts';
import { boundTranslate, translateWith, type LocaleSource, type Translate } from './i18n.ts';
import { useLocaleFace } from './hooks.ts';

/** 账号协议需要的依赖。 */
export interface VibenAccountDeps {
  readonly api: VibenApi;
  readonly localeSource: LocaleSource;
}

/** 一个可撤销的账号协议。 */
export interface VibenAccount {
  readonly protocol: InvestHomeAccountProtocol;
  dispose(): void;
}

/** 上游用户 → 首页认识的最小形状。 */
function toUser(user: VibenUser): InvestHomeUser {
  return {
    id: user.id,
    name: user.name,
    ...(user.handle === undefined ? {} : { handle: user.handle }),
    ...(user.avatarUrl === undefined ? {} : { avatarUrl: user.avatarUrl }),
  };
}

/** 会话响应 → 快照。 */
function snapshotOf(payload: VibenSessionPayload, t: Translate): InvestHomeAccountSnapshot {
  if (payload.status === 'authenticated' && payload.user !== undefined) {
    return { status: 'authenticated', user: toUser(payload.user) };
  }
  if (payload.status === 'unavailable') {
    return { status: 'unavailable', detail: errorText(t, payload.code ?? 'server') };
  }
  return { status: 'anonymous' };
}

/** 字段错误码 → 文案。 */
function fieldErrorText(t: Translate, code: AuthErrors[AuthField]): string | undefined {
  if (code === undefined) return undefined;
  return t(AUTH_ERROR_KEYS[code]);
}

/** 拼 `aria-describedby`(一个字段可能同时有提示与错误)。 */
function describedBy(...ids: Array<string | undefined>): string | undefined {
  const present = ids.filter((id): id is string => id !== undefined);
  return present.length === 0 ? undefined : present.join(' ');
}

/**
 * 造一个 Viben 登录协议。
 *
 * 初始状态是 `loading`,并**立刻**问一次 `/session`;之后只由显式动作(登录 / 注册 /
 * 退出 / 重试)改变,不做后台轮询 —— 首页不需要为了一个头像去反复打上游。
 * @param deps - 客户端与语言面。
 * @returns 协议与 dispose。
 */
export function createVibenAccount(deps: VibenAccountDeps): VibenAccount {
  const t = (): Translate => boundTranslate(deps.localeSource.getSnapshot());
  let snapshot: InvestHomeAccountSnapshot = { status: 'loading' };
  /** 站点根地址:认证面板用它拼服务条款/隐私政策链接(来自 `/session`)。 */
  let siteUrl: string | undefined;
  const listeners = new Set<() => void>();
  let disposed = false;

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        /* 订阅者抛错不该带走协议 */
      }
    }
  };

  const set = (next: InvestHomeAccountSnapshot): void => {
    if (disposed) return;
    snapshot = next;
    notify();
  };

  /** 记住站点地址(缺失时保留旧值)。 */
  const rememberSite = (payload: VibenSessionPayload): void => {
    if (typeof payload.siteUrl === 'string' && payload.siteUrl !== '') siteUrl = payload.siteUrl;
  };

  const load = async (): Promise<void> => {
    if (disposed) return;
    set({ status: 'loading' });
    const result = await deps.api.session();
    if (disposed) return;
    if (!result.ok) {
      set({ status: 'unavailable', detail: errorText(t(), result.code) });
      return;
    }
    rememberSite(result.value);
    set(snapshotOf(result.value, t()));
  };

  /**
   * 认证面板:登录 / 注册二选一。
   *
   * 模式切换保留邮箱(常见的手滑改模式),但**清掉密码** —— 一个模式里的密码
   * 不该悄悄带进另一个模式的请求。
   */
  const AuthPanel: ComponentType<InvestHomeAccountProps> = function VibenAuthPanel(
    props: InvestHomeAccountProps,
  ): ReactElement {
    const face = useLocaleFace(deps.localeSource);
    const translate = boundTranslate(face);
    const [mode, setMode] = useState<AuthMode>('signIn');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [username, setUsername] = useState('');
    const [displayName, setDisplayName] = useState('');
    const [reveal, setReveal] = useState(false);
    const [busy, setBusy] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);
    const [errors, setErrors] = useState<AuthErrors>({});

    const switchMode = useCallback((next: AuthMode): void => {
      if (busy) return;
      setMode(next);
      setPassword('');
      setReveal(false);
      setErrors({});
      setFormError(null);
    }, [busy]);

    const submit = useCallback((event: FormEvent<HTMLFormElement>): void => {
      event.preventDefault();
      if (busy) return;
      const values: AuthValues = { email, password, username, displayName };
      const found = validate(mode, values);
      setErrors(found);
      if (hasErrors(found)) {
        setFormError(null);
        return;
      }
      setBusy(true);
      setFormError(null);
      const request = mode === 'signUp'
        ? deps.api.register({
          email: email.trim(),
          username: username.trim(),
          displayName: displayName.trim(),
          password,
        })
        : deps.api.login(email.trim(), password);
      void request.then((result) => {
        if (disposed) return;
        setBusy(false);
        if (!result.ok) {
          setFormError(errorText(translate, result.code));
          return;
        }
        rememberSite(result.value);
        set(snapshotOf(result.value, translate));
        if (result.value.status === 'authenticated') props.onSignedIn();
        else setFormError(errorText(translate, 'server'));
      }).catch((reason: unknown) => {
        if (disposed) return;
        setBusy(false);
        setFormError(reason instanceof Error ? reason.message : String(reason));
      });
    }, [busy, deps.api, displayName, email, mode, password, props, translate, username]);

    const idOf = (field: AuthField): string => `dsh-invest-viben-auth-${field}`;
    const errorOf = (field: AuthField): string | undefined => fieldErrorText(translate, errors[field]);
    const field = (
      name: AuthField,
      label: string,
      control: ReactElement,
      options: { hint?: string; error?: string; action?: ReactElement } = {},
    ): ReactElement => createElement('div', { className: 'dsh-invest-viben-field' },
      createElement('div', { className: 'dsh-invest-viben-label-row' },
        createElement('label', { className: 'dsh-invest-viben-label', htmlFor: idOf(name) }, label),
        options.action === undefined ? null : options.action),
      control,
      options.error === undefined
        ? null
        : createElement('div', { id: `${idOf(name)}-error`, className: 'dsh-invest-viben-field-error' }, options.error),
      options.hint === undefined
        ? null
        : createElement('div', { id: `${idOf(name)}-hint`, className: 'dsh-invest-viben-field-hint' }, options.hint));

    const input = (name: AuthField, attrs: Record<string, unknown>): ReactElement => createElement('input', {
      id: idOf(name),
      name,
      className: 'dsh-invest-viben-input',
      'aria-invalid': errors[name] === undefined ? undefined : 'true',
      'aria-describedby': describedBy(
        errors[name] === undefined ? undefined : `${idOf(name)}-error`,
        name === 'username' ? `${idOf(name)}-hint` : undefined,
      ),
      ...attrs,
    });

    const score = passwordScore(password);
    const strengthLabel = score === 0
      ? undefined
      : translate(score === 1 ? 'auth.strength.weak' : score === 2 ? 'auth.strength.medium' : 'auth.strength.strong');

    const terms = siteUrl === undefined
      ? createElement('div', { className: 'dsh-invest-viben-auth-terms' },
        `${translate('auth.termsPrefix')} ${translate('auth.terms')} ${translate('auth.termsAnd')} ${translate('auth.privacy')}`)
      : createElement('div', { className: 'dsh-invest-viben-auth-terms' },
        `${translate('auth.termsPrefix')} `,
        createElement('a', {
          href: `${siteUrl}/terms`,
          target: '_blank',
          rel: 'noreferrer noopener',
        }, translate('auth.terms')),
        ` ${translate('auth.termsAnd')} `,
        createElement('a', {
          href: `${siteUrl}/privacy`,
          target: '_blank',
          rel: 'noreferrer noopener',
        }, translate('auth.privacy')));

    return createElement('form', {
      className: 'dsh-invest-viben-auth',
      onSubmit: submit,
      'aria-busy': busy,
      noValidate: true,
    },
    createElement('div', {
      className: 'dsh-invest-viben-auth-modes',
      role: 'group',
      'aria-label': translate('account.label'),
    },
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-viben-auth-mode',
      'aria-pressed': mode === 'signIn',
      disabled: busy,
      onClick: () => { switchMode('signIn'); },
    }, translate('auth.mode.signIn')),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-viben-auth-mode',
      'aria-pressed': mode === 'signUp',
      disabled: busy,
      onClick: () => { switchMode('signUp'); },
    }, translate('auth.mode.signUp'))),

    field('email', translate('auth.email'), input('email', {
      // 宿主的 Modal 按这个标记决定初始焦点(比 React autoFocus 更早/可归还)。
      'data-modal-autofocus': true,
      type: 'email',
      autoComplete: mode === 'signUp' ? 'email' : 'username',
      inputMode: 'email',
      spellCheck: false,
      value: email,
      placeholder: translate('auth.emailPlaceholder'),
      onChange: (event: ChangeEvent<HTMLInputElement>) => { setEmail(event.target.value); },
    }), {
      ...(errorOf('email') === undefined ? {} : { error: errorOf('email') }),
    }),

    mode === 'signUp'
      ? field('username', translate('auth.username'), input('username', {
        type: 'text',
        autoComplete: 'username',
        autoCapitalize: 'none',
        spellCheck: false,
        value: username,
        placeholder: translate('auth.usernamePlaceholder'),
        onChange: (event: ChangeEvent<HTMLInputElement>) => { setUsername(event.target.value); },
      }), {
        hint: translate('auth.usernameHint'),
        ...(errorOf('username') === undefined ? {} : { error: errorOf('username') }),
      })
      : null,

    mode === 'signUp'
      ? field('displayName', translate('auth.displayName'), input('displayName', {
        type: 'text',
        autoComplete: 'name',
        value: displayName,
        placeholder: translate('auth.displayNamePlaceholder'),
        onChange: (event: ChangeEvent<HTMLInputElement>) => { setDisplayName(event.target.value); },
      }), {
        ...(errorOf('displayName') === undefined ? {} : { error: errorOf('displayName') }),
      })
      : null,

    field('password', translate('auth.password'), createElement('div', { className: 'dsh-invest-viben-password' },
      input('password', {
        type: reveal ? 'text' : 'password',
        autoComplete: mode === 'signUp' ? 'new-password' : 'current-password',
        value: password,
        placeholder: translate(mode === 'signUp' ? 'auth.passwordPlaceholder' : 'auth.passwordPlaceholderSignIn'),
        onChange: (event: ChangeEvent<HTMLInputElement>) => { setPassword(event.target.value); },
      }),
      createElement('button', {
        type: 'button',
        className: 'dsh-invest-viben-reveal',
        'aria-label': reveal ? translate('auth.hidePassword') : translate('auth.showPassword'),
        'aria-pressed': reveal,
        onClick: () => { setReveal((current) => !current); },
      }, createElement(reveal ? EyeOff : Eye, { size: 15, 'aria-hidden': true }))), {
      ...(errorOf('password') === undefined ? {} : { error: errorOf('password') }),
      ...(mode === 'signIn' && siteUrl !== undefined
        ? {
          action: createElement('a', {
            className: 'dsh-invest-viben-label-action',
            href: `${siteUrl}/forgot-password`,
            target: '_blank',
            rel: 'noreferrer noopener',
          }, translate('auth.forgotPassword')),
        }
        : {}),
    }),

    mode === 'signUp' && score > 0
      ? createElement('div', {
        className: 'dsh-invest-viben-strength',
        'data-score': String(score),
        'aria-label': `${translate('auth.strengthLabel')}: ${strengthLabel ?? ''}`,
      },
      createElement('span', { className: 'dsh-invest-viben-strength-bars', 'aria-hidden': true },
        [1, 2, 3].map((bar) => createElement('span', {
          key: bar,
          className: 'dsh-invest-viben-strength-bar',
          'data-on': score >= bar ? 'true' : 'false',
        }))),
      createElement('span', { className: 'dsh-invest-viben-strength-label' }, strengthLabel ?? ''))
      : null,

    formError === null ? null : createElement('div', { className: 'dsh-invest-viben-error-text', role: 'alert' }, formError),

    mode === 'signUp' ? terms : null,

    /*
     * 提交键在滚动区里吸底:320×568 的弹窗内容会超过一屏,主操作不能跟着
     * 密码框一起滚到看不见的地方。
     */
    createElement('div', { className: 'dsh-invest-viben-auth-actions' },
      createElement('button', {
        type: 'submit',
        className: 'dsh-invest-viben-button is-primary is-block',
        disabled: busy,
      }, createElement(mode === 'signUp' ? UserPlus : LogIn, { size: 15, 'aria-hidden': true }),
      busy
        ? translate(mode === 'signUp' ? 'auth.signingUp' : 'auth.signingIn')
        : translate(mode === 'signUp' ? 'auth.signUp' : 'auth.signIn'))));
  };

  const protocol: InvestHomeAccountProtocol = {
    id: 'viben',
    label: () => translateWith(deps.localeSource, 'account.label'),
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    AuthPanel,
    signOut: async () => {
      await deps.api.logout();
      set({ status: 'anonymous' });
    },
    refresh: () => { void load(); },
  };

  void load();

  return {
    protocol,
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
