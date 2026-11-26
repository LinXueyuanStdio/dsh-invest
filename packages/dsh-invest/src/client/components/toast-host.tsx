/**
 * 通知宿主的 React 外壳:只负责给出承载 div,并把 toaster 的生命周期挂到挂载/卸载上。
 *
 * `t` 与 `subscribeLocale` 每次渲染都是新函数,所以用 ref 取最新的一份;effect 的依赖
 * 数组必须为空 —— 拿它们当依赖会在每次父组件重渲染时重建 toaster,把屏幕上的通知清空。
 *
 * @module dsh-invest/client/components/toast-host
 */

import { createElement, useEffect, useRef, type ReactElement } from 'react';

import type { Translate } from '../i18n.ts';
import { mountInvestToaster } from '../notifications.ts';

export interface InvestToastHostProps {
  readonly t: Translate;
  readonly subscribeLocale?: (listener: () => void) => () => void;
}

export function InvestToastHost({ t, subscribeLocale }: InvestToastHostProps): ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const latest = useRef<InvestToastHostProps>({ t, subscribeLocale });
  latest.current = { t, subscribeLocale };

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return undefined;
    const subscribe = latest.current.subscribeLocale;
    return mountInvestToaster(host, {
      translate: (key, params) => latest.current.t(key, params),
      ...(subscribe === undefined ? {} : { subscribeLocale: (listener: () => void) => subscribe(listener) }),
    });
  }, []);

  return createElement('div', { className: 'dsh-invest-toast-host', ref: hostRef });
}
