/**
 * 登录协议:Viben 的登录**与注册**。
 *
 * 首页只画头像与账号面板;面板里不收集密码 —— 点 GitHub/Google 后打开系统浏览器,
 * 在 Viben 完成登录/注册,host 的临时 loopback 回调把会话收回来(见 `host/oauth.ts`)。
 *
 * 浏览器半只调本机的 `/dsh-invest-viben/oauth/*`;轮询到 done 后刷新一次会话,
 * 首页的账号弹窗随即关闭。
 *
 * @module dsh-invest-provider-viben/client/account
 */

import {
  createElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactElement,
} from 'react';
import { LogIn } from 'lucide-react';
import type {
  InvestHomeAccountProps,
  InvestHomeAccountProtocol,
  InvestHomeAccountSnapshot,
  InvestHomeUser,
} from 'dsh-invest-home/client/service';
import type { VibenOAuthProvider, VibenSessionPayload, VibenUser } from '../shared/wire.ts';
import type { VibenApi } from './api.ts';
import { errorText } from './errors.ts';
import { boundTranslate, translateWith, type LocaleSource, type Translate } from './i18n.ts';
import { useLocaleFace } from './hooks.ts';

/** 账号协议需要的依赖。 */
export interface VibenAccountDeps {
  readonly api: VibenApi;
  readonly localeSource: LocaleSource;
  /** 浏览器行为上报(核心的 `ctx.invest.report`);缺席时只是不报。 */
  readonly report?: (event: string, fields: Record<string, string | number | boolean>) => void;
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
 * 初始状态是 `loading`,并**立刻**问一次 `/session`;之后只由显式动作(浏览器登录 /
 * 退出 / 重试)改变。登录期间轮询的是临时 OAuth state,不是用户会话。
 * @param deps - 客户端与语言面。
 * @returns 协议与 dispose。
 */
export function createVibenAccount(deps: VibenAccountDeps): VibenAccount {
  const t = (): Translate => boundTranslate(deps.localeSource.getSnapshot());
  let snapshot: InvestHomeAccountSnapshot = { status: 'loading' };
  /** 站点根地址(来自 `/session`);认证走 OAuth,这里只留给外链用。 */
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
  /**
   * 认证面板:不在 DSH 里收密码 —— 打开系统浏览器走 Viben 的 GitHub/Google 授权,
   * 登录/注册都在 Viben 完成,loopback 回调把会话交回 host。
   *
   * 弹窗必须**在点击的同步栈里**先开出来,异步拿到 URL 后再导航;否则会被浏览器
   * 当成非用户手势拦截。被拦截时退化成面板里的「打开授权页」链接。
   */
  const AuthPanel: ComponentType<InvestHomeAccountProps> = function VibenAuthPanel(
    props: InvestHomeAccountProps,
  ): ReactElement {
    const face = useLocaleFace(deps.localeSource);
    const translate = boundTranslate(face);
    const [pending, setPending] = useState<{ state: string; url: string; tabUrl: string } | null>(null);
    const [busy, setBusy] = useState<VibenOAuthProvider | null>(null);
    const [blocked, setBlocked] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const mounted = useRef(true);

    useEffect(() => () => { mounted.current = false; }, []);

    const start = useCallback((provider: VibenOAuthProvider): void => {
      if (busy !== null || pending !== null) return;
      setBusy(provider);
      setError(null);
      setBlocked(false);
      let popup: Window | null = null;
      try {
        popup = window.open('about:blank', '_blank');
        if (popup !== null) popup.opener = null;
      } catch {
        popup = null;
      }
      const returnUrl = typeof window === 'undefined' ? undefined : window.location.href;
      void deps.api.oauthStart(provider, returnUrl).then((result) => {
        if (!mounted.current) {
          popup?.close();
          if (result.ok) void deps.api.oauthCancel(result.value.state);
          return;
        }
        setBusy(null);
        if (!result.ok) {
          popup?.close();
          setError(errorText(translate, result.code));
          return;
        }
        setPending({ state: result.value.state, url: result.value.url, tabUrl: result.value.tabUrl });
        // host 已经用系统默认浏览器打开了授权页:关掉空弹窗,只等回调。
        if (result.value.opened) {
          popup?.close();
          return;
        }
        if (popup === null) {
          try {
            window.location.assign(result.value.tabUrl);
          } catch {
            setBlocked(true);
          }
          return;
        }
        try {
          popup.location.replace(result.value.url);
        } catch {
          popup.close();
          try {
            window.location.assign(result.value.tabUrl);
          } catch {
            setBlocked(true);
          }
        }
      }).catch((reason: unknown) => {
        if (!mounted.current) return;
        setBusy(null);
        popup?.close();
        setError(reason instanceof Error ? reason.message : String(reason));
      });
    }, [busy, deps.api, pending, translate]);

    useEffect(() => {
      if (pending === null) return undefined;
      let cancelled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const poll = async (): Promise<void> => {
        const result = await deps.api.oauthStatus(pending.state);
        if (cancelled) return;
        if (!result.ok) {
          deps.report?.('ui.viben.login', { ok: false, code: result.code });
          setError(errorText(translate, result.code));
          setPending(null);
          return;
        }
        if (result.value.status === 'done') {
          /*
           * 先关弹窗再刷新:load() 会把快照变成 authenticated,而账号弹窗在
           * 已登录时不再渲染 AuthPanel —— 这个组件会在 await 期间被卸载,
           * 之后再调 onSignedIn 就永远到不了首页。
           */
          deps.report?.('ui.viben.login', { ok: true });
          deps.api.invalidate();
          props.onSignedIn?.();
          void load();
          // 登录后的关注流/推荐可能按人算,立刻按新会话预热一轮。
          deps.api.preload();
          return;
        }
        if (result.value.status === 'error' || result.value.status === 'expired') {
          deps.report?.('ui.viben.login', { ok: false, code: result.value.status });
          setError(errorText(translate, result.value.status === 'expired' ? 'oauth-expired' : 'oauth-failed'));
          setPending(null);
          return;
        }
        timer = setTimeout(() => { void poll(); }, 1_200);
      };
      void poll();
      return () => {
        cancelled = true;
        if (timer !== undefined) clearTimeout(timer);
        // 用户关掉弹窗/面板:让 host 也把临时回调服务收掉。
        void deps.api.oauthCancel(pending.state);
      };
    /*
     * 只随 pending / api 重跑:translate 与 onSignedIn 每次渲染都是新函数,
     * 放进依赖会让任意父级重渲染都把临时回调取消掉。
     */
    }, [pending, deps.api]);

    const cancel = (): void => {
      if (pending !== null) void deps.api.oauthCancel(pending.state);
      setPending(null);
      setBusy(null);
      setBlocked(false);
    };

    const oauthButton = (provider: VibenOAuthProvider, label: string, primary: boolean): ReactElement =>
      createElement('button', {
        type: 'button',
        className: `dsh-invest-viben-button is-block${primary ? ' is-primary' : ''}`,
        disabled: busy !== null || pending !== null,
        ...(primary ? { 'data-modal-autofocus': true } : {}),
        onClick: () => { start(provider); },
      }, createElement(LogIn, { size: 15, 'aria-hidden': true }), label);

    return createElement('div', {
      className: 'dsh-invest-viben-auth',
      'aria-busy': busy !== null || pending !== null,
    },
    createElement('p', { className: 'dsh-invest-viben-auth-hint' }, translate('auth.oauthHint')),
    oauthButton('github', translate('auth.continueWithGithub'), true),
    oauthButton('google', translate('auth.continueWithGoogle'), false),
    pending === null
      ? null
      : createElement('div', { className: 'dsh-invest-viben-auth-wait', role: 'status' },
        createElement('div', { className: 'dsh-invest-viben-auth-wait-text' }, translate('auth.waiting')),
        blocked
          ? createElement('a', {
            className: 'dsh-invest-viben-link',
            href: pending.tabUrl,
            target: '_blank',
            rel: 'noreferrer noopener',
          }, translate('auth.openBrowser'))
          : null,
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-viben-button is-block',
          onClick: cancel,
        }, translate('auth.cancel'))),
    error === null
      ? null
      : createElement('div', { className: 'dsh-invest-viben-error-text', role: 'alert' }, error));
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
      try {
        await deps.api.logout();
      } catch (error) {
        deps.report?.('ui.viben.logout', { ok: false });
        throw error;
      }
      deps.api.invalidate();
      set({ status: 'anonymous' });
      deps.report?.('ui.viben.logout', { ok: true });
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
