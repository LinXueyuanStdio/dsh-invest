/**
 * 首页的展示面。
 *
 * 三块:
 *  1. **头部** —— 登录头像、搜索、消息同一行;搜索是横跨中间剩余宽度的输入框按钮;
 *  2. **可注入的 tablist** —— 条目来自 `dsh-invest-home.tabs` 席位,首页不认任何
 *     具体 tab;左右滑动翻页,上下滚动时粘滞在顶部;
 *  3. **tab 详情** —— 每个 tab 的外壳都在 track 上,内容只挂「已访问 ∪ 相邻」的
 *     那几页(相邻是为了拖拽时看得见,已访问是为了切回来不丢状态)。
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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type UIEvent as ReactUIEvent,
} from 'react';
import { Bell, Search } from 'lucide-react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import {
  readAccountSnapshot,
  subscribeAccount,
  type InvestHomeAccountProtocol,
  type InvestHomeAccountSnapshot,
  type InvestHomeRegistry,
} from '../account.ts';
import type { InvestPagesApi, RenderSlot } from 'dsh-invest/client/service';
import { createGlobalSymbolSearch, prefetchGlobalSymbolCatalog, type SymbolSearchHandle } from 'dsh-invest/client';
import { HOME_SEARCH_PAGE_KIND, HOME_TABS_SLOT } from '../constants.ts';
import type { InvestHomeSearchHub } from '../discover/search.ts';
import { preferSearchPage } from '../discover/search.ts';
import { useSearchProvider } from '../discover/search-panel.tsx';
import { SearchOverlay } from '../discover/search-overlay.tsx';
import { translateWith, type LocaleSource, type Translate } from '../i18n.ts';
import { applyScroll, scrollTopOf } from '../scroll.ts';
import { readTabs, useSlotEntries } from '../slots.ts';
import type { SlotsLike } from '../types.ts';
import { AccountAvatar } from './account-avatar.tsx';
import { UpdateBanner } from './update-banner.tsx';
import { UpdateButton } from './update-button.tsx';
import { AccountDialog } from './account-dialog.tsx';
import { Pager } from './pager.tsx';
import { TabStrip } from './tab-strip.tsx';

/** 首页 props(导航页宿主给的环境 + 三个注入面)。 */
export interface HomePageProps {
  readonly slots?: SlotsLike;
  readonly registry: InvestHomeRegistry;
  readonly localeSource: LocaleSource;
  /** 插件更新面(`ctx.invest.update`);缺席时头像右边不画更新按钮。 */
  readonly update?: import('../types.ts').InvestUpdateFace;
  readonly locale?: string;
  readonly sessionId?: string;
  readonly workspace?: string;
  /** 老核心回退搜索的来源注册表;当前核心的 symbol search 不用它。 */
  readonly searchHub?: InvestHomeSearchHub;
  /**
   * 宿主页面栈;窄屏的搜索页要压进它。缺席时窄屏也退回浮层。
   */
  readonly pages?: InvestPagesApi;
  /**
   * 核心命名空间的翻译函数(页面的 `t`)。symbol search 的标题/占位/状态词都在
   * 核心字典里;缺席(老核心)时退回首页自己的搜索浮层。
   */
  readonly symbolT?: Translate;
  /** 选中标的后打开详情;缺席时搜索仍可打开,只是选中不跳转。 */
  readonly openInstrument?: (instrumentId: string, template?: string, name?: string) => boolean;
  /** 请求重新打开引导（核心的 `ctx.invest.onboarding`）；缺席时不画入口。 */
  readonly onRestartGuide?: () => void;
  /** 上报一条浏览器侧行为(核心的 `ctx.invest.report`);缺席时只是不报。 */
  readonly report?: (event: string, fields: Record<string, string | number | boolean>) => void;
  /** 宿主 renderSlot。 */
  readonly renderSlot?: RenderSlot;
}

/** 当前展开的行内面板(同时只开一个)。搜索是独立的模态浮层,不占这一行。 */
type Disclosure = 'account' | 'messages' | null;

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
  const base = useId().replace(/:/g, '');

  const entries = useSlotEntries(props.slots, HOME_TABS_SLOT);
  const tabs = useMemo(() => readTabs(entries), [entries]);
  const protocol = useSyncExternalStore(registry.subscribe, registry.account, registry.account);
  const defaultTabId = useSyncExternalStore(registry.subscribe, registry.defaultTab, registry.defaultTab);
  const snapshot = useAccountSnapshot(protocol);
  // 来源可能迟到(viben 在首页之后挂载),所以订阅注册表而不是只取一次。
  const provider = useSearchProvider(props.searchHub);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [disclosure, setDisclosure] = useState<Disclosure>(null);
  const update = props.update;
  const [searchOpen, setSearchOpen] = useState(false);

  /*
   * 初始落点:提供方提名的 id(例如「发现」)> 注册顺序第一项。用户点过之后
   * `activeId` 优先,切换 tab 不会把选择抢回去。
   */
  const activeTab = tabs.find((tab) => tab.id === activeId)
    ?? tabs.find((tab) => tab.id === defaultTabId)
    ?? tabs[0];
  const activeIndex = activeTab === undefined ? -1 : tabs.indexOf(activeTab);

  /*
   * 已访问过的面板 id。面板外壳永远渲染(track 位移与 aria 关系都靠它),
   * 但内容只在「已访问 ∪ 相邻」时挂载:相邻是为了拖拽时邻居看得见,已访问是为了
   * 切回来不丢状态(不卸载 = 缓存)。
   */
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set<string>());
  useLayoutEffect(() => {
    if (activeTab === undefined) return;
    const id = activeTab.id;
    setVisited((previous) => (previous.has(id) ? previous : new Set(previous).add(id)));
  }, [activeTab]);

  const isMounted = (index: number, id: string): boolean =>
    Math.abs(index - activeIndex) <= 1 || visited.has(id);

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
    // 重复点当前 tab 不算一次切换;默认落点也不经过这里(所以不会被当成用户行为)。
    if (id !== activeTab?.id) props.report?.('ui.home.tab', { tab: id });
    setActiveId(id);
    resetScroll();
  }, [activeTab?.id, props.report, resetScroll]);

  const shift = useCallback((direction: -1 | 1): void => {
    if (activeIndex < 0) return;
    const next = tabs[activeIndex + direction];
    if (next === undefined) return;
    selectTab(next.id);
  }, [activeIndex, selectTab, tabs]);

  const toggle = useCallback((next: Exclude<Disclosure, null>): void => {
    setDisclosure((current) => (current === next ? null : next));
  }, []);

  /** 宽屏的 symbol search 句柄:只建一次,换语言时用 ref 取当前翻译。 */
  const symbolSearch = useRef<SymbolSearchHandle | undefined>(undefined);
  const symbolLive = useRef({
    symbolT: props.symbolT,
    openInstrument: props.openInstrument,
  });
  symbolLive.current = {
    symbolT: props.symbolT,
    openInstrument: props.openInstrument,
  };
  useEffect(() => () => {
    symbolSearch.current?.destroy();
    symbolSearch.current = undefined;
  }, []);

  /*
   * 首页落定后预取全市场目录:用户点开搜索时已经有行,不用盯着「正在读取」等
   * 几十页翻完。延迟半秒避开首屏的卡片请求;核心没有这条公开面时静默跳过。
   */
  useEffect(() => {
    if (typeof prefetchGlobalSymbolCatalog !== 'function') return undefined;
    const timer = setTimeout(() => { prefetchGlobalSymbolCatalog(); }, 500);
    return () => { clearTimeout(timer); };
  }, []);

  /**
   * 宽屏打开核心的 symbol search 弹窗。
   *
   * 返回 false 表示这个核心没有公开面(老核心):调用方退回首页自己的搜索浮层。
   * 搜索的文案走核心字典,不能拿首页的 `t`(会漏出 `symbolSearch.*` key)。
   */
  const openSymbolSearch = useCallback((): boolean => {
    const t = symbolLive.current.symbolT;
    if (t === undefined || typeof createGlobalSymbolSearch !== 'function') return false;
    try {
      symbolSearch.current ??= createGlobalSymbolSearch({
        t: () => symbolLive.current.symbolT ?? t,
        onSelect: (symbol) => { void symbolLive.current.openInstrument?.(symbol); },
      });
      symbolSearch.current.open();
      return true;
    } catch {
      return false;
    }
  }, []);

  /**
   * 打开搜索:窄屏压页面栈(页面里是同一个 symbol search 面板),宽屏开 symbol
   * search 弹窗;只有老核心缺这条公开面时才退回首页自己的搜索浮层。
   *
   * 判定在点击时做一次,resize 不会把已经打开的面换掉;页面没注册时也退回弹窗。
   */
  const openSearch = useCallback((): void => {
    const pages = props.pages;
    if (pages !== undefined && preferSearchPage()) {
      try {
        pages.open({ kind: HOME_SEARCH_PAGE_KIND, params: {} });
        return;
      } catch {
        /* 页面未注册:继续走弹窗 */
      }
    }
    if (openSymbolSearch()) return;
    setSearchOpen(true);
  }, [openSymbolSearch, props.pages]);

  // 首帧同步一次滚动变量:浏览器恢复滚动位置时不会先发一次 scroll。
  useEffect(() => {
    const node = rootRef.current;
    if (node !== null) applyScroll(node, scrollTopOf(node));
  }, []);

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
    createElement('div', { className: 'dsh-invest-home-hero-inner' },
      createElement(AccountAvatar, {
        snapshot,
        hasProvider: protocol !== undefined,
        open: disclosure === 'account',
        onToggle: () => { toggle('account'); },
        t,
      }),
      update === undefined ? null : createElement(UpdateButton, {
        update,
        t,
        ...(props.locale === undefined ? {} : { locale: props.locale }),
      }),
      /*
       * 搜索做成头像与消息之间的输入框样式按钮:它不接收输入,点击才决定打开
       * 哪一面(窄屏整页 / 宽屏浮层)。真正的输入框在 SearchPanel 里。
       */
      createElement('button', {
        type: 'button',
        className: 'dsh-invest-home-search-trigger',
        'data-testid': 'home-search-trigger',
        'aria-label': t('search.open'),
        onClick: openSearch,
      },
      createElement(Search, {
        size: 16,
        strokeWidth: 1.75,
        'aria-hidden': true,
        className: 'dsh-invest-home-search-glyph',
      }),
      createElement('span', { className: 'dsh-invest-home-search-trigger-text' }, t('search.placeholder'))),
      createElement('button', {
        type: 'button',
        className: 'dsh-invest-home-icon',
        'aria-label': t('messages.open'),
        'aria-expanded': disclosure === 'messages',
        onClick: () => { toggle('messages'); },
      }, createElement(Bell, { size: 17, strokeWidth: 1.75, 'aria-hidden': true })))),

  update === undefined ? null : createElement(UpdateBanner, { update, t }),

  /*
   * 回退路径的宽屏浮层:当前核心优先开 `createGlobalSymbolSearch`;只有老核心缺这条
   * 公开面时这里才会被打开。窄屏的回退页由 `pages/search-page.tsx` 提供。
   */
  createElement(SearchOverlay, {
    open: searchOpen,
    onClose: () => { setSearchOpen(false); },
    t,
    ...(provider === undefined ? {} : { provider }),
  }),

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
    }, isMounted(index, tab.id)
      ? (() => {
        const owner = {
          ...(props.locale === undefined ? {} : { locale: props.locale }),
          active: tab.id === activeTab?.id,
          ...(tab.id === activeTab?.id || Math.abs(index - activeIndex) > 1 ? {} : { warm: true }),
          ...(props.sessionId === undefined ? {} : { sessionId: props.sessionId }),
          ...(props.workspace === undefined ? {} : { workspace: props.workspace }),
          // 兼容旧契约:tab 仍收到 search,但首页不再往这里传非空词(搜索走浮层)。
          search: '',
          onSignIn: () => { setDisclosure('account'); },
        };
        return props.renderSlot === undefined
          ? createElement(tab.component, owner)
          : props.renderSlot('dsh-invest-home.tabs', owner, { only: tab.id }) as ReactElement;
      })()
      : null)))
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
