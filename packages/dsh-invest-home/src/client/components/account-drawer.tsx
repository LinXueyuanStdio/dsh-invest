/**
 * 账号面板:头像点开后的**行内**展开区。
 *
 * 刻意不做浮层(portal + fixed):首页根节点是容器查询的容器,`container-type` 会
 * 把它变成 fixed 后代的包含块;而行内展开既没有这个坑,在窄侧栏里也不会遮住
 * tab 条。展开区随页面滚走,收起靠头像再点一次或右上角的关闭。
 *
 * @module dsh-invest-home/client/components/account-drawer
 */

import { createElement, useState, type ReactElement } from 'react';
import { LogOut, RefreshCw, X } from 'lucide-react';
import type { InvestHomeAccountProtocol, InvestHomeAccountSnapshot } from '../account.ts';
import type { Translate } from '../i18n.ts';

/** 账号面板 props。 */
export interface AccountDrawerProps {
  readonly t: Translate;
  readonly protocol?: InvestHomeAccountProtocol;
  readonly snapshot: InvestHomeAccountSnapshot;
  readonly locale?: string;
  readonly sessionId?: string;
  readonly workspace?: string;
  readonly onClose: () => void;
  readonly onSignedIn: () => void;
}

/**
 * 账号面板。
 * @param props - 协议、快照与环境。
 * @returns 行内展开的区块。
 */
export function AccountDrawer(props: AccountDrawerProps): ReactElement {
  const { t, protocol, snapshot } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signOut = (): void => {
    if (protocol?.signOut === undefined || busy) return;
    setBusy(true);
    setError(null);
    void Promise.resolve()
      .then(() => protocol.signOut?.())
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => { setBusy(false); });
  };

  const refresh = (): void => {
    try {
      protocol?.refresh?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const body = ((): ReactElement => {
    if (protocol === undefined) {
      return createElement('div', null,
        createElement('div', { className: 'dsh-invest-home-drawer-text' }, t('account.noProvider')),
        createElement('div', { className: 'dsh-invest-home-drawer-hint' }, t('account.noProviderHint')));
    }
    if (snapshot.status === 'loading') {
      return createElement('div', { className: 'dsh-invest-home-account-row' },
        createElement('span', { className: 'dsh-invest-home-spinner', 'aria-hidden': true }),
        createElement('span', { className: 'dsh-invest-home-drawer-text' }, t('account.loading')));
    }
    if (snapshot.status === 'unavailable') {
      return createElement('div', null,
        createElement('div', { className: 'dsh-invest-home-drawer-text' }, snapshot.detail ?? t('account.unavailableHint')),
        protocol.refresh === undefined
          ? null
          : createElement('button', {
            type: 'button',
            className: 'dsh-invest-home-button',
            style: { marginTop: '8px' },
            onClick: refresh,
          }, createElement(RefreshCw, { size: 14, 'aria-hidden': true }), t('account.retry')));
    }
    if (snapshot.status === 'authenticated') {
      const user = snapshot.user;
      return createElement('div', null,
        createElement('div', { className: 'dsh-invest-home-account-row' },
          createElement('div', { style: { minWidth: 0 } },
            createElement('div', { className: 'dsh-invest-home-account-name' }, user?.name ?? ''),
            user?.handle === undefined
              ? null
              : createElement('div', { className: 'dsh-invest-home-account-handle' }, `@${user.handle}`))),
        error === null ? null : createElement('div', { className: 'dsh-invest-home-drawer-hint', role: 'alert' }, error),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-home-button',
          style: { marginTop: '8px' },
          disabled: busy,
          onClick: signOut,
        }, createElement(LogOut, { size: 14, 'aria-hidden': true }), t('account.signOut')));
    }
    const LoginPanel = protocol.LoginPanel;
    if (LoginPanel === undefined) {
      return createElement('div', null,
        createElement('div', { className: 'dsh-invest-home-drawer-text' }, t('account.noForm')),
        createElement('div', { className: 'dsh-invest-home-drawer-hint' }, t('account.noFormHint')));
    }
    return createElement(LoginPanel, {
      ...(props.locale === undefined ? {} : { locale: props.locale }),
      ...(props.sessionId === undefined ? {} : { sessionId: props.sessionId }),
      ...(props.workspace === undefined ? {} : { workspace: props.workspace }),
      onSignedIn: props.onSignedIn,
    });
  })();

  return createElement('section', {
    className: 'dsh-invest-home-drawer',
    'aria-label': t('account.menu'),
    'data-plugin': protocol?.id,
  },
  createElement('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
    createElement('div', { className: 'dsh-invest-home-drawer-title' }, t('account.menu')),
    createElement('div', { style: { flex: '1 1 auto' } }),
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-home-icon',
      'aria-label': t('account.close'),
      onClick: props.onClose,
    }, createElement(X, { size: 15, 'aria-hidden': true }))),
  body);
}
