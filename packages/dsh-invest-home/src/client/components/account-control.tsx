import { Fragment, createElement, useCallback, useRef, useSyncExternalStore, type ReactElement } from 'react';
import {
  readAccountSnapshot,
  subscribeAccount,
  type InvestHomeAccountProtocol,
  type InvestHomeAccountSnapshot,
  type InvestHomeRegistry,
} from '../account.ts';
import type { Translate } from '../i18n.ts';
import { AccountAvatar } from './account-avatar.tsx';
import { AccountDialog } from './account-dialog.tsx';

/** 两份快照是否是同一个值(用于 `useSyncExternalStore` 的引用稳定)。 */
function sameSnapshot(a: InvestHomeAccountSnapshot, b: InvestHomeAccountSnapshot): boolean {
  if (a.status !== b.status || a.detail !== b.detail) return false;
  if (a.user === undefined || b.user === undefined) return a.user === b.user;
  return a.user.id === b.user.id && a.user.name === b.user.name
    && a.user.handle === b.user.handle && a.user.avatarUrl === b.user.avatarUrl;
}

/**
 * 订阅登录协议的快照。
 *
 * `getSnapshot` 必须返回稳定引用,否则 React 会认为每次都变了。协议返回新对象
 * 是合理的(它每次从状态重建),所以这里按字段比较、只在真的变了时换引用。
 * @param protocol - 当前协议。
 * @returns 归一后的快照。
 */
function useAccountSnapshot(protocol: InvestHomeAccountProtocol | undefined): InvestHomeAccountSnapshot {
  const cache = useRef<{ readonly has: boolean; readonly protocol?: InvestHomeAccountProtocol; readonly value?: InvestHomeAccountSnapshot }>({ has: false });
  const getSnapshot = useCallback((): InvestHomeAccountSnapshot => {
    const next = readAccountSnapshot(protocol);
    const previous = cache.current;
    if (previous.has && previous.protocol === protocol && previous.value !== undefined
      && sameSnapshot(previous.value, next)) {
      return previous.value;
    }
    cache.current = { has: true, ...(protocol === undefined ? {} : { protocol }), value: next };
    return next;
  }, [protocol]);
  const subscribe = useCallback(
    (listener: () => void) => subscribeAccount(protocol, listener),
    [protocol],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** 首页和其他导航页共用同一份登录协议、头像与账号弹窗。 */
export function AccountControl(props: {
  readonly registry: InvestHomeRegistry;
  readonly t: Translate;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly locale?: string;
  readonly sessionId?: string;
  readonly workspace?: string;
}): ReactElement {
  const { registry, t, open, onOpenChange, ...environment } = props;
  const protocol = useSyncExternalStore(registry.subscribe, registry.account, registry.account);
  const snapshot = useAccountSnapshot(protocol);
  const close = (): void => { onOpenChange(false); };
  return createElement(Fragment, null,
    createElement(AccountAvatar, {
      snapshot, t, open, hasProvider: protocol !== undefined,
      onToggle: () => { onOpenChange(!open); },
    }),
    open ? createElement(AccountDialog, {
      ...environment, snapshot, t,
      ...(protocol === undefined ? {} : { protocol }),
      onClose: close, onSignedIn: close,
    }) : null);
}
