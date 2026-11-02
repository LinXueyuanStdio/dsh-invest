/**
 * 浏览器半入口:右侧栏「自选」tab、`watchlist:table` 窗口、语言/偏好/命令/快捷键。
 *
 * ## 静态 inject 只有 `slots`
 *
 * 与核心同一条判据:`slots` 是外壳核心服务,任何部署都有;`sidebarRightTabs`、
 * `locale`、`configForms`、`invest`、`commands`、`shortcuts`、`notifications`
 * 都可能晚到或不存在,一律动态注入 + 形状再证。缺了只降级。
 *
 * ## 两阶段注册
 *
 * 1. `sidebarRightTabs.register({ id, kind, title, guide })` —— 类型声明;
 * 2. `slots.inject('sidebar.right.pane.tab', ...) → slots.register(...)` —— 正文。
 *
 * 外加 `sidebar.right.pane.tab.title` 席位画 chip 的图标与名字(类型注册里没有
 * `icon` 字段,那是 `guide` 条目的)。
 *
 * @module dsh-invest-watchlist/client
 */

import { createElement, useMemo, useSyncExternalStore, type ReactElement } from 'react';
import { ListChecks } from 'lucide-react';
import { createRoot } from 'react-dom/client';
import type {
  InvestScope,
  InvestWorkbenchServiceLike,
  WindowComponentProps,
} from 'dsh-invest/client/service';
import {
  BODY_SLOT,
  NAMESPACE,
  SETTINGS_SLOT,
  TITLE_SLOT,
  WATCHLIST_TAB_ID,
  WATCHLIST_WINDOW_ID,
} from './constants.ts';
import { makeSettingsCard } from './components/settings-card.tsx';
import { WatchlistSurface } from './components/watchlist-surface.tsx';
import { makeWatchlistWindow } from './window.tsx';
import { builtInColumns } from './columns.ts';
import { boundTranslate, translateWith, createLocaleSource, type LocaleSource } from './i18n.ts';
import { DICT_EN, DICT_ZH } from './i18n.ts';
import {
  commandUiOf,
  commandsOf,
  configFormsFaceOf,
  entrySeated,
  investOf,
  layoutOf,
  localeFaceOf,
  notificationsOf,
  shortcutsOf,
  sidebarTabsOf,
  slotsOf,
} from './services.ts';
import { createWatchlistSettings, type WatchlistSettingsStore } from './settings.ts';
import { ensureStyles } from './styles.ts';
import type {
  ClientCtx,
  CommandsLike,
  NotificationsLike,
  SidebarRightTabsLike,
  SlotsLike,
  SessionsSnapshotLike,
  TabSessionProps,
} from './types.ts';

/** Cordis 插件名。 */
export const name = 'dsh-invest-watchlist';

/** 静态依赖:只有外壳核心服务。 */
export const inject = ['slots'];

/** 一个可观察的单值持有者(晚到的服务要让已经渲染的面重渲染)。 */
interface ValueStore<T> {
  subscribe(listener: () => void): () => void;
  getSnapshot(): T | undefined;
  set(value: T | undefined): void;
}

/**
 * 造一个单值持有者。
 * @returns 持有者。
 */
function createValueStore<T>(): ValueStore<T> {
  let value: T | undefined;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => value,
    set(next) {
      if (next === value) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

/** 已经注册过窗口类型的 invest 实例(HMR/重注入时不重复注册)。 */
const windowOwners = new WeakSet<object>();

/** 自选图标(行内 SVG,不依赖宿主图标包)。 */
function watchlistIcon(size: number): ReactElement {
  return createElement(ListChecks, {
    size,
    strokeWidth: 1.75,
    'aria-hidden': 'true',
    style: { flex: 'none' },
  });
}

/**
 * 把内建列注册进核心的扩展注册表。
 *
 * 已经存在的 id 跳过(HMR/重注入),所以「注册一次」与「服务重新出现」都安全。
 * @param invest - 核心服务面。
 * @param localeSource - 语言面(列标题是 thunk,跟随语言)。
 * @returns 本次注册的 disposer。
 */
function registerBuiltInColumns(
  invest: InvestWorkbenchServiceLike,
  localeSource: LocaleSource,
): Array<() => void> {
  const disposers: Array<() => void> = [];
  const existing = new Set(invest.watchlist.snapshot().columns.map((column) => column.id));
  for (const column of builtInColumns(() => boundTranslate(localeSource.getSnapshot()))) {
    if (existing.has(column.id)) continue;
    try {
      disposers.push(invest.watchlist.registerColumn(column));
    } catch (error) {
      console.warn(`[dsh-invest-watchlist] 内建列 '${column.id}' 注册失败:${String(error)}`);
    }
  }
  return disposers;
}

/**
 * 浏览器半入口。
 * @param ctx - 浏览器插件上下文。
 */
export function apply(ctx: ClientCtx): void {
  ensureStyles();
  const slots: SlotsLike | undefined = slotsOf(ctx);
  if (slots === undefined) {
    console.warn('[dsh-invest-watchlist] slots 形状不符,自选 tab 未注册。');
    return;
  }
  if (entrySeated(ctx, BODY_SLOT, WATCHLIST_TAB_ID)) {
    console.info('[dsh-invest-watchlist] 本页已挂载过本插件,跳过重复注册。');
    return;
  }
  if (typeof ctx.inject !== 'function') {
    console.warn('[dsh-invest-watchlist] ctx.inject 不可用,自选 tab 未注册。');
    return;
  }

  const localeSource = createLocaleSource();
  const settings: WatchlistSettingsStore = createWatchlistSettings();
  const investHolder = createValueStore<InvestWorkbenchServiceLike>();
  const notificationsHolder = createValueStore<NotificationsLike>();
  const tabsHolder = createValueStore<SidebarRightTabsLike>();
  const layoutHolder = createValueStore<{ openRightbar(track: boolean, fullscreen: boolean): void }>();

  const t = (key: string, params?: Record<string, string | number>): string =>
    translateWith(localeSource, key, params);
  const notify = (message: string): void => {
    const notifications = notificationsHolder.getSnapshot();
    try {
      notifications?.notify({ title: t('tab.title'), body: message, level: 'success' });
    } catch {
      /* 通知是可选面 */
    }
  };

  /**
   * 打开 tab(降级路径)。
   *
   * 必须先展开右侧栏:sidebar-right 的 `openTab` 只作用于**已 adopt 的会话**,
   * 而会话是在展开时 adopt 的。顺序反了的表现是「命令执行了,面板没出现」。
   */
  const openTab = (): void => {
    try {
      layoutHolder.getSnapshot()?.openRightbar(true, false);
    } catch {
      /* 布局服务缺席:继续尝试直接开 tab */
    }
    const tabs = tabsHolder.getSnapshot();
    /*
     * 展开右侧栏是 React 状态更新;`openTab` 在 adopt 之前调用会被静默丢弃。
     * 50ms 足够一次提交,又短到用户感知不到。拿不到 tabs 时不排这个定时器。
     */
    if (tabs !== undefined) {
      setTimeout(() => {
        try {
          tabs.openTab?.(WATCHLIST_TAB_ID);
        } catch {
          /* 宿主没有 openTab:只是少一个入口 */
        }
      }, 50);
    }
  };

  /**
   * 命令/快捷键的入口:优先开**工作台窗口**,没有窗口能力才退回 tab。
   *
   * 新页面里右侧栏还没有 adopt 会话,`openTab` 会被宿主静默丢弃 —— 命令看起来
   * 什么也没打开。工作台窗口是全局的(product surface),不依赖会话;核心支持
   * `windowType` 时它才是可靠入口。窗口打开失败(铺层缺席/类型没注册)时仍退回
   * tab,不让一个入口彻底失效。
   */
  const openWatchlist = (): void => {
    const invest = investHolder.getSnapshot();
    if (invest !== undefined && invest.features.includes('windowType')) {
      try {
        invest.openWindow(
          { typeId: WATCHLIST_WINDOW_ID },
          { kind: 'global', workspaceId: null, sessionId: null },
        );
        return;
      } catch {
        /* 窗口层不可用:退回 tab */
      }
    }
    openTab();
  };

  // 语言:注册字典 + 把服务面交给界面。缺了走本地默认语言。
  ctx.inject(['locale'], (injected) => {
    const face = localeFaceOf(injected.get('locale'));
    if (face === undefined) {
      console.warn('[dsh-invest-watchlist] locale 形状不符,界面回退默认语言。');
      return;
    }
    localeSource.set(face);
    let disposeDictionaries = (): void => { /* 未注册成功时无事可撤 */ };
    try {
      disposeDictionaries = face.register(NAMESPACE, { zh: DICT_ZH, en: DICT_EN });
    } catch (error) {
      console.warn(`[dsh-invest-watchlist] 字典注册被拒(界面回退默认语言):${String(error)}`);
    }
    return () => {
      localeSource.set(undefined);
      disposeDictionaries();
    };
  });

  // 偏好:cards 由 host 的 Config 提供命名空间;缺服务时 store 停在默认值。
  ctx.inject(['configForms'], (injected) => {
    const forms = configFormsFaceOf(injected.get('configForms'));
    if (forms === undefined) {
      console.warn('[dsh-invest-watchlist] configForms 形状不符,偏好停在默认值。');
      return;
    }
    ctx.effect(() => settings.attach(forms.get(NAMESPACE)), 'dsh-invest-watchlist: settings scope');
    ctx.effect(() => forms.whileServed([NAMESPACE], () => slots.inject(SETTINGS_SLOT, () => slots.register(
      { name: SETTINGS_SLOT, key: NAMESPACE, locale: NAMESPACE },
      makeSettingsCard(settings, localeSource),
    ))), 'dsh-invest-watchlist: settings card');
  });

  // 布局:openTab 需要右侧栏先展开(见 openTab 的注释)。
  ctx.inject(['layout'], (injected) => {
    const layout = layoutOf(injected.get('layout'));
    layoutHolder.set(layout === undefined ? undefined : {
      openRightbar: (track, fullscreen) => layout.openRightbar(track, fullscreen),
    });
    return () => {
      if (layoutHolder.getSnapshot() !== undefined) layoutHolder.set(undefined);
    };
  });

  // 通知:只持有服务面,不注册任何东西。
  ctx.inject(['notifications'], (injected) => {
    const face = notificationsOf(injected.get('notifications'));
    notificationsHolder.set(face);
    return () => {
      if (notificationsHolder.getSnapshot() === face) notificationsHolder.set(undefined);
    };
  });

  // 命令与快捷键:缺了 tab 与主表照常工作。
  /*
   * `/watchlist`:真正的输入框命令注册表是 `commandUi`(不是 host 的 `commands`,
   * 后者管人类命令的执行与结果文本)。保留 `commands` 那条是给旧部署的降级 ——
   * 两个都缺席时只是少一个入口。
   */
  ctx.inject(['commandUi'], (injected) => {
    const commandUi = commandUiOf(injected.get('commandUi'));
    if (commandUi === undefined) return;
    try {
      return commandUi.register({
        name: 'watchlist',
        label: () => t('command.open'),
        // 真实运行时无条件调用它;不给就是 candidates 里的一条 TypeError。
        available: () => true,
        ui: { kind: 'action', run: () => openWatchlist() },
      });
    } catch (error) {
      console.warn(`[dsh-invest-watchlist] /watchlist 命令注册被拒:${String(error)}`);
      return;
    }
  });
  ctx.inject(['commands'], (injected) => {
    const commands: CommandsLike | undefined = commandsOf(injected.get('commands'));
    if (commands === undefined) return;
    try {
      return commands.register({
        name: 'watchlist',
        description: t('command.open'),
        run: openWatchlist,
      });
    } catch (error) {
      console.warn(`[dsh-invest-watchlist] commands.register 被拒:${String(error)}`);
      return;
    }
  });
  ctx.inject(['shortcuts'], (injected) => {
    const shortcuts = shortcutsOf(injected.get('shortcuts'));
    if (shortcuts === undefined) return;
    const binding = { code: 'KeyW', modifiers: ['primary', 'shift'] };
    try {
      return shortcuts.register({
        id: 'dsh-invest-watchlist.open',
        label: () => t('shortcut.open'),
        aliases: ['watchlist', '自选'],
        defaults: {
          'desktop:macos': binding,
          'desktop:windows': binding,
          'desktop:linux': binding,
          'web:macos': binding,
          'web:windows': binding,
        },
        regions: ['page', 'editable', 'terminal'],
        modals: [],
        resolve: () => ({ status: 'handled', run: openWatchlist }),
      });
    } catch (error) {
      console.warn(`[dsh-invest-watchlist] 快捷键注册被拒:${String(error)}`);
      return;
    }
  });

  // 核心工作台:窗口类型 + 内建列。核心太老(没有 windowType/watchlist)就只少窗口。
  ctx.inject(['invest'], (injected) => {
    const invest = investOf(injected.get('invest'));
    if (invest === undefined) {
      console.warn('[dsh-invest-watchlist] invest 形状不符,窗口与扩展面未接。');
      return;
    }
    investHolder.set(invest);
    const disposers: Array<() => void> = [];
    if (invest.features.includes('windowType') && !windowOwners.has(invest)) {
      windowOwners.add(invest);
      try {
        disposers.push(invest.registerWindowType({
          id: WATCHLIST_WINDOW_ID,
          title: () => t('window.title'),
          singleton: true,
          instrumentAware: false,
          geometry: { w: 900, h: 560 },
          component: makeWatchlistWindow({
            localeSource,
            settings,
            onNotify: (message) => notify(message),
          }),
        }));
      } catch (error) {
        console.warn(`[dsh-invest-watchlist] 窗口类型注册被拒:${String(error)}`);
      }
    }
    if (Array.isArray(invest.features) && invest.features.includes('watchlist')) {
      disposers.push(...registerBuiltInColumns(invest, localeSource));
      /*
       * 把富自选视图挂进核心「投资」tab 的图表侧栏。核心只提供宿主与联动位,
       * 分组/表格/增删改查/详情都由本插件渲染,数据仍走同一份 `/watchlist`。
       */
      if (typeof invest.watchlist.registerPanelView === 'function') {
        try {
          let openDetail: (() => void) | undefined;
          disposers.push(invest.watchlist.registerPanelView({
            id: 'dsh-invest-watchlist:panel',
            onOpen() { openDetail?.(); },
            mount(container, api) {
              container.style.height = '100%';
              container.style.overflow = 'hidden';
              let root: ReturnType<typeof createRoot> | undefined;
              let observer: ResizeObserver | undefined;
              let undock: (() => void) | undefined;
              let detailHost: HTMLElement | undefined;
              if (typeof api.dockStrip === 'function') {
                detailHost = document.createElement('div');
                detailHost.className = 'dsh-invest-watchlist-detail-host';
                detailHost.hidden = true;
              }
              /** 面板可见后再 dock:构造期的 Vela workspace 还没有 stripsEl。 */
              const dockDetail = (): void => {
                if (undock !== undefined || detailHost === undefined || typeof api.dockStrip !== 'function') return;
                undock = api.dockStrip(detailHost);
              };
              openDetail = dockDetail;
              /*
               * 侧栏先建 DOM、点开才最大化。容器还是 0×0 时建 Grid,虚拟化会把
               * 首行算到窗口外;等它真的有尺寸再挂 React。
               */
              const render = (): void => {
                if (root !== undefined) return;
                const rect = container.getBoundingClientRect();
                if (rect.width === 0 || rect.height === 0) return;
                observer?.disconnect();
                observer = undefined;
                root = createRoot(container);
                root.render(createElement(WatchlistSurface, {
                  ctx,
                  /*
                   * 有会话 id 就是「这个会话的工作区」,即使 `api.workspace` 还没到
                   * (面板先建 DOM、绑定后到,或者宿主拿不到 workspace)。添加/动态
                   * 分组弹层按 scope 决定写哪一份;有会话却判成 global,会把新标的
                   * 写进全局自选,而表格读的是工作区那份 —— 看起来就像「加了没反应」。
                   * 只有连会话都没有时才按全局自选。
                   */
                  scope: api.workspace === undefined && api.sessionId === undefined
                    ? { kind: 'global', workspaceId: null, sessionId: null }
                    : { kind: 'workspace', workspaceId: null, sessionId: api.sessionId ?? null },
                  visible: true,
                  localeSource,
                  settings,
                  invest,
                  ...(api.sessionId === undefined ? {} : { sessionId: api.sessionId }),
                  // 请求带上它,Host 才能在会话服务给不出 cwd 时仍选中本工作区。
                  ...(api.workspace === undefined ? {} : { workspace: api.workspace }),
                  showAddBar: false,
                  showDetailHint: false,
                  showDetail: detailHost === undefined,
                  ...(detailHost === undefined ? {} : { detailTarget: detailHost }),
                  ...(api.headerSlot === undefined ? {} : { chromeTarget: api.headerSlot }),
                  onNotify: (message) => notify(message),
                  onSelectInstrument: (instrumentId) => {
                    const [venue, ticker] = instrumentId.split(':');
                    if (ticker === undefined || ticker === '') return;
                    api.onSelectSymbol(`${(venue ?? '').toUpperCase()}.HOST:${ticker.toUpperCase()}`);
                  },
                }));
              };
              if (typeof ResizeObserver === 'undefined') {
                render();
              } else {
                observer = new ResizeObserver(render);
                observer.observe(container);
              }
              return () => {
                observer?.disconnect();
                root?.unmount();
                openDetail = undefined;
                undock?.();
                detailHost?.remove();
              };
            },
          }));
        } catch (error) {
          console.warn(`[dsh-invest-watchlist] 富自选视图注册被拒:${String(error)}`);
        }
      }
    } else {
      console.warn('[dsh-invest-watchlist] 核心没有 watchlist 能力面:主表只用内建列。');
    }
    return () => {
      if (investHolder.getSnapshot() === invest) investHolder.set(undefined);
      for (const dispose of disposers.reverse()) {
        try {
          dispose();
        } catch {
          /* 已清理 */
        }
      }
    };
  });

  // 右侧栏 tab:类型 + 正文 + 标题,三处都包 ctx.effect。
  ctx.inject(['sidebarRightTabs'], (injected) => {
    const tabs = sidebarTabsOf(injected.get('sidebarRightTabs'));
    if (tabs === undefined) {
      console.warn('[dsh-invest-watchlist] sidebarRightTabs 形状不符,tab 未注册。');
      return;
    }
    if (entrySeated(ctx, BODY_SLOT, WATCHLIST_TAB_ID)) return;
    tabsHolder.set(tabs);

    const disposeType = tabs.register({
      id: WATCHLIST_TAB_ID,
      kind: WATCHLIST_TAB_ID,
      priority: 'extension',
      title: () => t('tab.title'),
      guide: [{
        order: 70,
        title: () => t('tab.guide'),
        description: () => t('tab.guideDescription'),
        icon: (props: { size?: number }) => watchlistIcon(props?.size ?? 16),
      }],
    });

    /** tab 正文:会话作用域 + 当前 invest/通知。 */
    function TabBody(props?: TabSessionProps): ReactElement {
      const invest = useSyncExternalStore(
        investHolder.subscribe,
        investHolder.getSnapshot,
        investHolder.getSnapshot,
      );
      const notifications = useSyncExternalStore(
        notificationsHolder.subscribe,
        notificationsHolder.getSnapshot,
        notificationsHolder.getSnapshot,
      );
      const fromHook = typeof props?.useSession === 'function'
        ? props.useSession((snapshot) => snapshot.sessionId)
        : undefined;
      const sessionId = typeof props?.sessionId === 'string'
        ? props.sessionId
        : typeof fromHook === 'string' ? fromHook : undefined;
      /*
       * 工作区只能从**会话列表**读: `useSession` 的 snapshot 是客户端会话对象,
       * 没有 `session.header`。读不到时只带会话头,Host 会按会话 id 解析(有时能成)。
       * 选择器按 sessionId 缓存 identity,宿主把它当订阅键。
       */
      const workspaceSelector = useMemo(
        () => (snapshot: SessionsSnapshotLike) =>
          sessionId === undefined ? undefined : snapshot.byId?.[sessionId]?.cwd,
        [sessionId],
      );
      const listed = typeof props?.useSessions === 'function'
        ? props.useSessions(workspaceSelector)
        : undefined;
      const workspace = typeof listed === 'string' && listed.trim() !== '' ? listed : undefined;
      const scope: InvestScope = { kind: 'session', workspaceId: null, sessionId: sessionId ?? null };
      return createElement(WatchlistSurface, {
        ctx,
        scope,
        visible: true,
        localeSource,
        settings,
        ...(sessionId === undefined ? {} : { sessionId }),
        ...(workspace === undefined ? {} : { workspace }),
        ...(invest === undefined ? {} : { invest }),
        onNotify: (message) => {
          try {
            notifications?.notify({ title: t('tab.title'), body: message, level: 'success' });
          } catch {
            /* 可选面 */
          }
        },
      });
    }

    const disposeBody = slots.inject(BODY_SLOT, () => slots.register(
      { name: BODY_SLOT, key: WATCHLIST_TAB_ID, locale: NAMESPACE },
      TabBody,
    ));
    const disposeTitle = slots.inject(TITLE_SLOT, () => slots.register(
      { name: TITLE_SLOT, key: WATCHLIST_TAB_ID },
      () => createElement('span', {
        className: 'dsh-invest-watchlist-tab-title',
        style: { color: 'var(--dsw-alias-label-tertiary)', display: 'flex', flex: 'none', gap: '6px' },
      }, watchlistIcon(16), t('tab.title')),
    ));
    return () => {
      if (tabsHolder.getSnapshot() === tabs) tabsHolder.set(undefined);
      disposeTitle();
      disposeBody();
      disposeType();
    };
  });
}

export type { WindowComponentProps };
