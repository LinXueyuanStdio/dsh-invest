/**
 * 登录协议的实现:Viben 邮箱密码登录。
 *
 * 暴露给首页的是**协议**,不是页面:首页只画头像与账号面板,这里给登录态、登录表单
 * 与退出。会话与密码都在 host 半处理(见 `src/host/routes.ts`),浏览器半只调本机的
 * `/dsh-invest-viben/login`。
 *
 * 数据态四种都覆盖:加载中、未登录(给表单)、已登录、不可用(给原因 + 重试)。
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
import { LogIn } from 'lucide-react';
import type {
  InvestHomeAccountProps,
  InvestHomeAccountProtocol,
  InvestHomeAccountSnapshot,
  InvestHomeUser,
} from 'dsh-invest-home/client/service';
import type { VibenSessionPayload, VibenUser } from '../shared/wire.ts';
import type { VibenApi } from './api.ts';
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

/**
 * 造一个 Viben 登录协议。
 *
 * 初始状态是 `loading`,并**立刻**问一次 `/session`;之后只由显式动作(登录 / 退出 /
 * 重试)改变,不做后台轮询 —— 首页不需要为了一个头像去反复打上游。
 * @param deps - 客户端与语言面。
 * @returns 协议与 dispose。
 */
export function createVibenAccount(deps: VibenAccountDeps): VibenAccount {
  const t = (): Translate => boundTranslate(deps.localeSource.getSnapshot());
  let snapshot: InvestHomeAccountSnapshot = { status: 'loading' };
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

  const load = async (): Promise<void> => {
    if (disposed) return;
    set({ status: 'loading' });
    const result = await deps.api.session();
    if (disposed) return;
    if (!result.ok) {
      set({ status: 'unavailable', detail: errorText(t(), result.code) });
      return;
    }
    set(snapshotOf(result.value, t()));
  };

  /**
   * 登录表单。它是首页账号面板里渲染的**唯一**界面;文案与字段都归本插件。
   * @param props - 首页给的环境(登录成功回调在里边)。
   * @returns 表单。
   */
  const LoginPanel: ComponentType<InvestHomeAccountProps> = function VibenLoginPanel(
    props: InvestHomeAccountProps,
  ): ReactElement {
    const face = useLocaleFace(deps.localeSource);
    const translate = boundTranslate(face);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = useCallback((event: FormEvent<HTMLFormElement>): void => {
      event.preventDefault();
      if (busy) return;
      const trimmed = email.trim();
      if (trimmed === '' || password === '') {
        setError(translate('account.missingFields'));
        return;
      }
      setBusy(true);
      setError(null);
      void deps.api.login(trimmed, password).then((result) => {
        if (disposed) return;
        setBusy(false);
        if (!result.ok) {
          setError(errorText(translate, result.code));
          return;
        }
        set(snapshotOf(result.value, translate));
        if (result.value.status === 'authenticated') props.onSignedIn();
      }).catch((reason: unknown) => {
        if (disposed) return;
        setBusy(false);
        setError(reason instanceof Error ? reason.message : String(reason));
      });
    }, [busy, email, password, props, translate]);

    return createElement('form', { className: 'dsh-invest-viben-login-form', onSubmit: submit },
      createElement('label', { className: 'dsh-invest-viben-field' },
        createElement('span', { className: 'dsh-invest-viben-label' }, translate('account.email')),
        createElement('input', {
          className: 'dsh-invest-viben-input',
          type: 'email',
          name: 'email',
          autoComplete: 'username',
          inputMode: 'email',
          spellCheck: false,
          value: email,
          placeholder: translate('account.emailPlaceholder'),
          onChange: (event: ChangeEvent<HTMLInputElement>) => { setEmail(event.target.value); },
        })),
      createElement('label', { className: 'dsh-invest-viben-field' },
        createElement('span', { className: 'dsh-invest-viben-label' }, translate('account.password')),
        createElement('input', {
          className: 'dsh-invest-viben-input',
          type: 'password',
          name: 'password',
          autoComplete: 'current-password',
          value: password,
          onChange: (event: ChangeEvent<HTMLInputElement>) => { setPassword(event.target.value); },
        })),
      error === null ? null : createElement('div', { className: 'dsh-invest-viben-error-text', role: 'alert' }, error),
      createElement('button', {
        type: 'submit',
        className: 'dsh-invest-viben-button is-primary',
        disabled: busy,
      }, createElement(LogIn, { size: 14, 'aria-hidden': true }),
      busy ? translate('account.signingIn') : translate('account.signIn')),
      createElement('div', { className: 'dsh-invest-viben-hint' }, translate('account.signInHint')));
  };

  const protocol: InvestHomeAccountProtocol = {
    id: 'viben',
    label: () => translateWith(deps.localeSource, 'account.label'),
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    LoginPanel,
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
