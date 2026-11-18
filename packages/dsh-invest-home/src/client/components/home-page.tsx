/**
 * 首页的展示面。
 *
 * 三块:
 *  1. **一行头部** —— 登录头像、搜索、消息;
 *  2. **可注入的 tablist** —— 条目来自 `dsh-invest-home.tabs` 席位,首页不认任何
 *     具体 tab;左右滑动翻页,上下滚动时粘滞在顶部;
 *  3. **tab 详情** —— 当前 tab 的面板,其余 `hidden` 但仍挂载(切回来不丢状态)。
 *
 * 动画全部由滚动写 CSS 变量驱动(见 `scroll.ts`),不触发重渲染。
 *
 * 数据态约定与仓库一致:tab 内容还没到/失败由 tab 自己回答(那是 provider 的数据),
 * 首页只负责「一个 tab 都没有」与「登录态读不到」这两种**自己没有数据**的情况,
 * 且两者都有可断言的文本,不存在转圈到底。
 *
 * @module dsh-invest-home/client/components/home-page
 */

import {
  createElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type FormEvent,
  type ReactElement,
  type UIEvent as ReactUIEvent,
} from 'react';
import { Bell, Search, X } from 'lucide-react';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import {
  readAccountSnapshot,
  subscribeAccount,
  type InvestHomeAccountProtocol,
  type InvestHomeAccountSnapshot,
  type InvestHomeRegistry,
} from '../account.ts';
import { HOME_TABS_SLOT } from '../constants.ts';
import { translateWith, type LocaleSource, type Translate } from '../i18n.ts';
import { applyScroll, scrollTopOf } from '../scroll.ts';
import { readTabs, useSlotEntries } from '../slots.ts';
import type { SlotsLike } from '../types.ts';
import { AccountAvatar } from './account-avatar.tsx';
import { AccountDialog } from './account-dialog.tsx';
import { Pager } from './pager.tsx';
import { TabStrip } from './tab-strip.tsx';

/** 首页 props(导航页宿主给的环境 + 两个注入面)。 */
export interface HomePageProps {
  readonly slots?: SlotsLike;
  readonly registry: InvestHomeRegistry;
  readonly localeSource: LocaleSource;
  readonly locale?: string;
  readonly sessionId?: string;
  readonly workspace?: string;
  /** 请求重新打开引导（核心的 `ctx.invest.onboarding`）；缺席时不画入口。 */
  readonly onRestartGuide?: () => void;
}

/** 当前展开的行内面板(同时只开一个)。 */
type Disclosure = 'account' | 'search' | 'messages' | null;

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

/** 触屏设备不自动聚焦输入框(否则会弹键盘)。 */
function coarsePointer(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/** 一个行内展开区的无障碍 id(由 useId 派生,同页多份也不撞)。 */
function domId(base: string, part: string): string {
  return `${base}-${part}`;
}

/**
 * 首页。
 * @param props - 注入面与环境。
 * @returns 首页页面。
 */
export function HomePage(props: HomePageProps): ReactElement {
  const { registry } = props;
  const t: Translate = (key, params) => translateWith(props.localeSource, key, params);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const base = useId().replace(/:/g, '');

  const entries = useSlotEntries(props.slots, HOME_TABS_SLOT);
  const tabs = useMemo(() => readTabs(entries), [entries]);
  const protocol = useSyncExternalStore(registry.subscribe, registry.account, registry.account);
  const defaultTabId = useSyncExternalStore(registry.subscribe, registry.defaultTab, registry.defaultTab);
  const snapshot = useAccountSnapshot(protocol);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [disclosure, setDisclosure] = useState<Disclosure>(null);
  const [search, setSearch] = useState('');

  /*
   * 初始落点:提供方提名的 id(例如「发现」)> 注册顺序第一项。用户点过之后
   * `activeId` 优先,切换 tab 不会把选择抢回去。
   */
  const activeTab = tabs.find((tab) => tab.id === activeId)
    ?? tabs.find((tab) => tab.id === defaultTabId)
    ?? tabs[0];
  const activeIndex = activeTab === undefined ? -1 : tabs.indexOf(activeTab);

  const idOf = useCallback((index: number): string => domId(base, `tab-${index}`), [base]);
  const panelIdOf = useCallback((index: number): string => domId(base, `panel-${index}`), [base]);

  /** 切页时回到顶部:否则新 tab 的第一屏会落在被上一页滚过的位置。 */
  const resetScroll = useCallback((): void => {
    const node = rootRef.current;
    if (node === null) return;
    node.scrollTop = 0;
    applyScroll(node, scrollTopOf(node));
  }, []);

  const selectTab = useCallback((id: string): void => {
    setActiveId(id);
    resetScroll();
  }, [resetScroll]);

  const shift = useCallback((direction: -1 | 1): void => {
    if (activeIndex < 0) return;
    const next = tabs[activeIndex + direction];
    if (next === undefined) return;
    selectTab(next.id);
  }, [activeIndex, selectTab, tabs]);

  const toggle = useCallback((next: Exclude<Disclosure, null>): void => {
    setDisclosure((current) => (current === next ? null : next));
  }, []);

  // 首帧同步一次滚动变量:浏览器恢复滚动位置时不会先发一次 scroll。
  useEffect(() => {
    const node = rootRef.current;
    if (node !== null) applyScroll(node, scrollTopOf(node));
  }, []);

  // 桌面端打开搜索时把焦点放进去;触屏不抢焦点(会弹键盘)。
  useEffect(() => {
    if (disclosure !== 'search' || coarsePointer()) return;
    searchRef.current?.focus();
  }, [disclosure]);

  // 搜索是导航行的一种状态,所以 Esc 必须能退回去(它没有自己的 Modal 层)。
  useEffect(() => {
    if (disclosure !== 'search') return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setDisclosure(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('keydown', onKeyDown); };
  }, [disclosure]);

  const onScroll = useCallback((event: ReactUIEvent<HTMLDivElement>): void => {
    applyScroll(event.currentTarget, scrollTopOf(event.currentTarget));
  }, []);

  const hasTabs = tabs.length > 0;

  return createElement('div', {
    ref: rootRef,
    className: 'dsh-invest-home-root',
    onScroll,
    'data-scrolled': 'false',
  },
  createElement('header', { className: 'dsh-invest-home-hero' },
    disclosure === 'search'
      /*
       * 搜索**原地替换**导航行,不插进文档流:插进去会把 sticky tab 条整条推下去。
       * 行高由 hero 的固定高度保证,所以开关搜索时下面的内容不动。
       */
      ? createElement('form', {
        className: 'dsh-invest-home-search-row',
        onSubmit: (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); },
      },
      createElement('input', {
        ref: searchRef,
        // 不用 type=search:Chrome 会在输入框里再画一个原生清除键,和右边我们自己的
        // 清除键并排变成两个叉。语义靠 aria-label 表达。
        type: 'text',
        enterKeyHint: 'search',
        className: 'dsh-invest-home-search',
        value: search,
        placeholder: t('search.placeholder'),
        'aria-label': t('search.placeholder'),
        onChange: (event: ChangeEvent<HTMLInputElement>) => { setSearch(event.target.value); },
      }),
      search === ''
        ? null
        : createElement('button', {
          type: 'button',
          className: 'dsh-invest-home-icon',
          'aria-label': t('search.clear'),
          onClick: () => { setSearch(''); },
        }, createElement(X, { size: 15, 'aria-hidden': true })),
      createElement(Button, {
        variant: 'ghost',
        size: 'sm',
        className: 'dsh-invest-home-search-cancel',
        onClick: () => { setDisclosure(null); },
      }, t('search.cancel')))
      : createElement('div', { className: 'dsh-invest-home-hero-inner' },
        createElement(AccountAvatar, {
          snapshot,
          hasProvider: protocol !== undefined,
          open: disclosure === 'account',
          onToggle: () => { toggle('account'); },
          t,
        }),
        createElement('div', { className: 'dsh-invest-home-hero-spacer' }),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-home-icon',
          'aria-label': t('search.open'),
          onClick: () => { toggle('search'); },
        }, createElement(Search, { size: 17, strokeWidth: 1.75, 'aria-hidden': true })),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-home-icon',
          'aria-label': t('messages.open'),
          'aria-expanded': disclosure === 'messages',
          onClick: () => { toggle('messages'); },
        }, createElement(Bell, { size: 17, strokeWidth: 1.75, 'aria-hidden': true })))),

  disclosure === 'account'
    ? createElement(AccountDialog, {
      t,
      ...(protocol === undefined ? {} : { protocol }),
      snapshot,
      ...(props.locale === undefined ? {} : { locale: props.locale }),
      ...(props.sessionId === undefined ? {} : { sessionId: props.sessionId }),
      ...(props.workspace === undefined ? {} : { workspace: props.workspace }),
      onClose: () => { setDisclosure(null); },
      onSignedIn: () => { setDisclosure(null); },
    })
    : null,

  disclosure === 'messages'
    ? createElement(Modal, {
      open: true,
      title: t('messages.title'),
      closeLabel: t('messages.close'),
      onClose: () => { setDisclosure(null); },
      className: 'dsh-invest-home-messages-dialog',
    }, createElement('div', { className: 'dsh-invest-home-messages-empty' }, t('messages.empty')))
    : null,

  hasTabs
    ? createElement(TabStrip, {
      tabs,
      activeId: activeTab?.id ?? '',
      onSelect: selectTab,
      label: t('tabs.label'),
      idOf,
      panelIdOf,
    })
    : null,

  hasTabs
    ? createElement(Pager, {
      index: activeIndex < 0 ? 0 : activeIndex,
      count: tabs.length,
      onShift: shift,
    }, tabs.map((tab, index) => createElement('div', {
      key: tab.id,
      id: panelIdOf(index),
      role: 'tabpanel',
      'aria-labelledby': idOf(index),
      className: 'dsh-invest-home-panel',
      'aria-hidden': tab.id === activeTab?.id ? undefined : true,
      tabIndex: tab.id === activeTab?.id ? 0 : -1,
      ref: (node: HTMLDivElement | null): void => {
        // 非当前页留在 track 上(滑动预览),但不可聚焦/点击。
        if (node !== null) node.inert = tab.id !== activeTab?.id;
      },
    }, createElement(tab.component, {
      ...(props.locale === undefined ? {} : { locale: props.locale }),
      active: tab.id === activeTab?.id,
      ...(props.sessionId === undefined ? {} : { sessionId: props.sessionId }),
      ...(props.workspace === undefined ? {} : { workspace: props.workspace }),
      search,
      onSignIn: () => { setDisclosure('account'); },
    }))))
    : createElement('div', { className: 'dsh-invest-home-empty' },
      createElement('div', { className: 'dsh-invest-home-empty-title' }, t('tabs.empty')),
      createElement('div', { className: 'dsh-invest-home-empty-hint' }, t('tabs.emptyHint')),
      props.onRestartGuide === undefined
        ? null
        : createElement('button', {
          type: 'button',
          className: 'dsh-invest-home-empty-action',
          onClick: props.onRestartGuide,
        }, t('tabs.emptyAction'))));
}
