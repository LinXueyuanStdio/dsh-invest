/**
 * dsh-invest 浏览器半入口:注册官方右侧栏 tab(类型 + 正文 + 标题),
 * 并把语言与偏好两条可选能力接上。
 *
 * 注册路径(照 dsh-client-ui-sidebar-right 的公开两阶段):
 *   1. `ctx.inject(['sidebarRightTabs'], …)` 等服务到位后,
 *      `tabs.register({ id, kind, title, guide })` —— 类型声明;
 *   2. `ctx.slots.inject('sidebar.right.pane.tab', …)` → `slots.register(…, Body)` —— 正文;
 *   3. `sidebar.right.pane.tab.title` 席位 —— chip 上的图标 + 名字。
 *
 * ## 静态 inject 里为什么只有 `slots`
 *
 * cordis 的静态 `inject` 只有「必需」一种语义:声明了就**必须等到位**,而等待本身
 * 会挡住整条客户端启动链(表现是整个 Web UI 起不来)。所以判据是「这个服务是不是
 * **外壳核心**、在任何部署里都一定在」:
 *   · `slots` —— 是。界面在它就一定在,所以它留在静态 `inject` 里,这样
 *     `ctx.slots` 是**合法**的属性访问(cordis 会拒绝访问未声明的服务属性);
 *   · `sidebarRightTabs` —— 否。真会来,只是比我们的 `apply` 晚;
 *   · `locale` / `configForms` —— 否。它们来自另外的插件包(语言、设置),
 *     一个精简过的部署完全可能没有。
 *
 * 后三类一律走动态 `ctx.inject`。三种写法的取舍:
 *   · 静态 inject ⇒ 太硬(服务不来就一起挂);
 *   · `ctx.get()` 采样一次 ⇒ 太早(服务晚到就永远不接,且不报错);
 *   · `ctx.inject([...], cb)` ⇒ 正好:到了就接,不来就什么都不做,不阻塞本插件激活。
 *
 * ## 二次挂载守卫
 *
 * 见 `services.ts` 的 `entrySeated`。没有它,同一个 bundle 被挂两次会让每个席位
 * 画两遍 —— client-plugin runner 为每次注册强制分配新的 shadowing priority,
 * 所以注册表自带的同 id 去重在跨挂载时永远不触发。
 * @module dsh-invest/client
 */

import { createElement, Fragment, type ReactElement } from 'react';
import { TrendingUp, Wallet } from 'lucide-react';
import { BUILD_STAMP } from '../shared/about.ts';
import type { LocaleId } from '../shared/locale.ts';
import { ChartTabsPage } from './components/chart-tabs-page.tsx';
import { TradingWorkspacePage } from './components/trading-workspace-page.tsx';
import { InvestTab, type InvestTabProps } from './components/invest-tab.tsx';
import { makeSettingsCard } from './components/settings-card.tsx';
import { SessionApprovalDialog } from './components/session-approval-dialog.tsx';
import { NAMESPACE, STRATEGY_TAB_ID, TAB_ID } from './constants.ts';
import type { FrameScheduler } from './frame-batch.ts';
import { DICT_EN, DICT_ZH, type Translate } from './i18n.ts';
import { createInvestWorkbenchService } from './invest/service.ts';
import { setWatchlistPanelProvider } from './invest/panel-host.ts';
import { setPageInvest } from './invest/page-link.ts';
import { globalScope } from './invest/scope.ts';
import { WindowLayer } from './invest/window-layer.tsx';
import { createLocaleSource, type LocaleSource } from './locale-source.ts';
import { setRequestLocale } from './session.ts';
import { configFormsFaceOf, entrySeated, localeFaceOf, slotsOf } from './services.ts';
import { createInvestSettings } from './settings.ts';
import { mountShell } from './shell.ts';
import { setUiWorkspace, type UiWorkspaceFace } from './navigation.ts';
import { ensureStyles } from './styles.ts';
import type { ClientCtx, SidebarRightTabsLike, TabSessionProps } from './types.ts';
import { translateWith } from './viewkit.ts';

/** Cordis 插件名。 */
export const name = 'dsh-invest';

/** 静态依赖:只有外壳核心服务。理由见文件头。 */
export const inject = ['slots'];

/** 正文席位名。 */
const BODY_SLOT = 'sidebar.right.pane.tab';

/** 标题席位名。 */
const TITLE_SLOT = 'sidebar.right.pane.tab.title';

/**
 * 窗口层在 `shell.overlay` 上的席位 id。
 *
 * 带命名空间前缀:那一席是**列表槽**,别的插件也会往上放东西(例如 dsh-git 的提示条),
 * 所以 id 必须能一眼看出是谁的。
 */
const WINDOW_LAYER_ID = 'dsh-invest.windows';

export { NAMESPACE, STRATEGY_TAB_ID, TAB_ID } from './constants.ts';

/**
 * 浏览器半入口。
 * @param ctx - 浏览器插件上下文。
 */
export function apply(ctx: ClientCtx): void {
  ensureStyles();
  // 前端产物同样会陈旧:刷新页面会重新拉 lib/client.js,但**不会**重新拉 host 半。
  // 把构建时间打进控制台,便于对照「界面是新的、host 是旧的」这种版本错配。
  console.info(`[dsh-invest] client build ${BUILD_STAMP} UTC`);

  const slots = slotsOf(ctx);
  if (slots === undefined) {
    console.warn('[dsh-invest] slots 服务形状不符,右侧栏 tab 未注册。');
    return;
  }
  // 二次挂载守卫(见文件头)。失败开放:探测失误只会导致重复注册,不会导致不注册。
  if (entrySeated(ctx, BODY_SLOT, TAB_ID) || entrySeated(ctx, BODY_SLOT, STRATEGY_TAB_ID)) {
    console.info('[dsh-invest] 本页已经挂载过本插件,跳过重复注册。');
    return;
  }
  if (typeof ctx.inject !== 'function') {
    console.warn('[dsh-invest] ctx.inject 不可用,右侧栏 tab 未注册。');
    return;
  }

  /*
   * 页面级外壳:连接、路径路由与 ready 握手都建在 `apply`(不是 tab 组件里),
   * 于是「tab 还没打开」不等于「没有客户端」—— 宿主的 navigate 才有落点。
   * 它同时提供 `investActions` / `investIndicatorEngines` 两个客户端注册表。
   */
  /*
   * 偏好先建:壳要一个读「后台会话要面板时怎么办」的 getter。传值会把那一刻的
   * 选择冻死 —— 用户可能在设置页里随时改。
   */
  const settings = createInvestSettings();
  const shell = mountShell(ctx, { panelSwitch: () => settings.getSnapshot().panelSwitch });
  /*
   * 把 `chart` 的占位换成真页面。这一步必须在 `mountShell` 之后:`mountShell` 先
   * 登记路径、后填组件(见它的注释),所以这里拿到的是一个已知会被填上的占位。
   * 页面组件本身不 import Vela(它在 effect 里动态加载),所以这一行不会让插件
   * 激活时执行图表库。
   */
  // 路径 'chart' 现在装的是「标签页宿主」：一个 tab = 一份 chart.json。
  shell.setPage('chart', ChartTabsPage);
  shell.setPage('strategy', TradingWorkspacePage);
  ctx.effect(() => () => shell.dispose(), 'dsh-invest: shell');

  const localeSource = createLocaleSource();
  const invest = createInvestWorkbenchService({
    warn: (message) => { console.warn(`[dsh-invest] ${message}`); },
  });
  /*
   * 富自选视图由 dsh-invest-watchlist 注册;图表侧栏与主表共用这一份视图。
   * 没有视图时侧栏退回标的列表(仍读同一份自选文档)。
   */
  setWatchlistPanelProvider(() => invest.watchlist.panelView());
  setPageInvest(invest);

  /*
   * 服务面:子插件通过 `ctx.invest` 拿到窗口/widget/数据视图的注册表。
   *
   * 提供不出去**不阻塞本插件** —— 界面照常,只是没有子插件能挂上来。所以它不抛,
   * 只报一句:一个 `provide` 失败就把整个 tab 干掉是不成比例的。
   */
  if (typeof ctx.provide !== 'function') {
    console.warn('[dsh-invest] ctx.provide 不可用,子插件拿不到 ctx.invest(界面不受影响)。');
  } else {
    try {
      ctx.provide('invest', invest);
      console.info(`[dsh-invest] 服务面 ctx.invest 已就绪(能力:${invest.features.join(' / ')})。`);
    } catch (error) {
      console.warn(`[dsh-invest] ctx.invest 注册被拒(子插件挂不上来):${String(error)}`);
    }
  }

  /*
   * 窗口层挂进 `shell.overlay` —— 宿主唯一的**帧级浮层**
   * (`position: absolute; inset: 0; z-index: 20; pointer-events: none`,子元素 opt-in)。
   *
   * 为什么是它:浮窗需要一个不占任何列、又在所有列之上的承载面,而这是宿主提供的唯一一个
   * (见 docs/architecture/04-window-manager.md §1)。**整页画布**走 `main` 那条路,
   * 与这里互不影响。
   *
   * 作用域:这一层画的是**全局**窗口(跨会话常驻的盯盘类)。会话作用域的窗口由
   * 会话作用域的承载面画(右侧栏 tab 的正文里,那里有 `sessionId`)—— 同一个组件,
   * 两个作用域,而不是两套渲染。
   */
  const rafScheduler: FrameScheduler = {
    request: (callback) => requestAnimationFrame(callback),
    cancel: (handle) => { cancelAnimationFrame(handle); },
  };
  ctx.effect(() => slots.inject('shell.overlay', () => {
    // 二次挂载守卫:与正文席位同一条理由(见文件头)。
    if (entrySeated(ctx, 'shell.overlay', WINDOW_LAYER_ID)) return undefined;
    return slots.register(
      { name: 'shell.overlay', id: WINDOW_LAYER_ID, locale: NAMESPACE },
      () => createElement(Fragment, null,
        createElement(WindowLayer, {
          ctx,
          invest,
          scope: globalScope(),
          t: (key, params) => translateWith(localeSource, NAMESPACE, key, params),
          scheduler: rafScheduler,
        }),
        /*
         * 批准框与窗口层同一个席位:它只在后台会话要面板、且用户选了「先问我」
         * 时出现,所以常驻在这里没有代价。它自己 portal 到 body(见组件注释)。
         */
        createElement(SessionApprovalDialog, {
          t: (key, params) => translateWith(localeSource, NAMESPACE, key, params),
        }),
      ),
    );
  }), 'dsh-invest: window layer');

  /*
   * 切会话(`uiWorkspace.openSession`):后台会话要面板时,要么把人切过去,要么
   * 至少说出「这个部署做不到」。所以它必须是**可选**注入 —— 精简外壳没有这个
   * 服务时,插件照常加载,只是那条路走 `blocked-session`。
   */
  ctx.inject(['uiWorkspace'], (injected) => {
    setUiWorkspace(injected.get('uiWorkspace') as UiWorkspaceFace | undefined);
    return () => setUiWorkspace(undefined);
  });

  /*
   * 语言:注册字典 + 把服务面交给界面。两者都在延迟注入里,所以一个没装语言插件的
   * 部署只是界面走英文(见 `i18n.ts` 的 fallbackTranslate),而不是整个 tab 不出现。
   */
  ctx.inject(['locale'], (injected) => {
    const face = localeFaceOf(injected.get('locale'));
    if (face === undefined) {
      console.warn('[dsh-invest] locale 到了但形状不符,界面回退到默认语言。');
      return;
    }
    localeSource.set(face);
    /*
     * Host 侧的问题面板没有 `ctx.locale`:把当前语言放进每次请求的头,Host 记住
     * 最后一次,审批文案就只出一种语言。语言切换时订阅会把它换掉。
     */
    const syncRequestLocale = (): void => {
      setRequestLocale(face.getSnapshot().active);
    };
    syncRequestLocale();
    const disposeLocaleSubscription = face.subscribe(syncRequestLocale);
    let disposeDictionaries = (): void => { /* 未注册成功时无事可撤 */ };
    try {
      disposeDictionaries = face.register(NAMESPACE, { zh: DICT_ZH, en: DICT_EN });
      console.info(`[dsh-invest] 字典已注册(${NAMESPACE}: zh + en)。`);
    } catch (error) {
      // 命名空间已被占用(同页第二次挂载的残余注册)。不注册字典,但服务面照常可用。
      console.warn(`[dsh-invest] 字典注册被拒(界面回退到默认语言):${String(error)}`);
    }
    return () => {
      disposeLocaleSubscription();
      setRequestLocale(undefined);
      localeSource.set(undefined);
      disposeDictionaries();
    };
  });

  /*
   * 偏好:Host 侧的 `dsh-invest` 命名空间由 host 半的 Config 提供(见 src/host/config.ts)。
   * `configForms` 缺席时 store 停在默认值,界面照常渲染 —— 而且完全不出现这张卡片。
   */
  ctx.inject(['configForms'], (injected) => {
    const forms = configFormsFaceOf(injected.get('configForms'));
    if (forms === undefined) {
      console.warn('[dsh-invest] configForms 到了但形状不符,偏好停在默认值。');
      return;
    }
    ctx.effect(() => settings.attach(forms.get(NAMESPACE)), 'dsh-invest: settings scope');
    ctx.effect(() => forms.whileServed([NAMESPACE], () => slots.inject('plugins.bundle.config', () => slots.register(
      { name: 'plugins.bundle.config', key: NAMESPACE, locale: NAMESPACE },
      makeSettingsCard(settings, localeSource),
    ))), 'dsh-invest: settings card');
  });

  /*
   * tab 类型 + 正文 + 标题。两个页面各注册一份:投资(图表/活动的壳)与投资策略
   * (交易工作区)。
   *
   * 回调体必须**幂等**:服务重新出现时 cordis 可能再调一次,而上一次的 disposer
   * 未必已经跑。所以在注册正文之前再读一次账本 —— 只靠 apply 开头那一次不够。
   */
  ctx.inject(['sidebarRightTabs'], function dshInvestSidebarTab(injected) {
    const tabs = injected.get('sidebarRightTabs') as SidebarRightTabsLike | undefined;
    if (tabs === undefined || typeof tabs.register !== 'function') {
      console.warn('[dsh-invest] sidebarRightTabs 到了但形状不符(没有 register),跳过 tab 注册。');
      return;
    }
    if (entrySeated(ctx, BODY_SLOT, TAB_ID) || entrySeated(ctx, BODY_SLOT, STRATEGY_TAB_ID)) return;

    /** 文案 key → 每次都按当前语言求值的标题函数(宿主会在语言切换后重新取)。 */
    const textOf = (key: string): (() => string) => () => translateWith(localeSource, NAMESPACE, key);

    /**
     * 注册一个页面 tab:类型 + 正文席位 + 标题席位。
     *
     * 三件必须绑在**同一个 id** 上:类型 id 是正文/标题席位 key 的查找键,换一个
     * 就对不上宿主打开的那个 tab。
     * @param spec - id、文案 key、guide 排序、图标与可选的固定页面。
     * @returns 撤掉这三处注册的 disposer。
     */
    const registerPageTab = (spec: {
      id: string;
      titleKey: string;
      descriptionKey: string;
      order: number;
      icon: (props: { size?: number }) => ReactElement;
      page?: InvestTabProps['page'];
    }): (() => void) => {
      const disposeType = tabs.register({
        id: spec.id,
        kind: spec.id,
        priority: 'extension',
        title: textOf(spec.titleKey),
        guide: [{
          order: spec.order,
          title: textOf(spec.titleKey),
          description: textOf(spec.descriptionKey),
          icon: spec.icon,
        }],
      });

      /*
       * 正文组件收下宿主的会话标准 props(`sessionId` / `useSession` /
       * `useSessions`)并原样传给 `InvestTab` —— 它据此把会话 id 放进请求头、
       * 从会话列表拿到工作区,Host 才能选中这个会话的工作区。
       * props 在测试/旧宿主里可能整个缺席,所以参数是可选的。
       */
      const disposeBody = slots.inject(BODY_SLOT, () => slots.register(
        { name: BODY_SLOT, key: spec.id, locale: NAMESPACE },
        (props?: TabSessionProps) => createElement(InvestTab, {
          localeSource,
          sessionId: props?.sessionId,
          useSession: props?.useSession,
          useSessions: props?.useSessions,
          ...(spec.page === undefined ? {} : { page: spec.page }),
        }),
      ));

      /*
       * chip 上的图标 + 名字走**标题席位**,不是类型定义。
       *
       * 类型注册的字段里没有 `icon`(`icon` 只存在于 `guide` 的条目上,给胶囊用);
       * chip 的呈现归 `sidebar.right.pane.tab.title` 这一席。不注册这一席时,
       * 宿主用的是打开时捕获的纯文本标题 —— 能用,但没有图标。
       */
      const disposeTitle = slots.inject(TITLE_SLOT, () => slots.register(
        { name: TITLE_SLOT, key: spec.id },
        () => InvestTabTitle(localeSource, spec.titleKey, spec.icon({ size: 16 })),
      ));

      return () => {
        disposeTitle();
        disposeBody();
        disposeType();
      };
    };

    const disposers = [
      registerPageTab({
        id: TAB_ID,
        titleKey: 'tab.invest',
        descriptionKey: 'sidebar.guideDescription',
        order: 60,
        icon: (props) => createElement(TrendingUp, { size: props?.size ?? 16, 'aria-hidden': true }),
      }),
      /*
       * 交易工作区**自己的** tab:图表页右上角那个按钮打开它,而不是把当前 tab 的
       * 路径切到 strategy —— 路径是页面级单例,切过去就没有「回到图表」的入口。
       */
      registerPageTab({
        id: STRATEGY_TAB_ID,
        titleKey: 'tab.strategy',
        descriptionKey: 'sidebar.guideStrategyDescription',
        order: 61,
        icon: (props) => createElement(Wallet, { size: props?.size ?? 16, 'aria-hidden': true }),
        page: TradingWorkspacePage,
      }),
    ];

    console.info(`[dsh-invest] 右侧栏 tab 已注册 (${TAB_ID}, ${STRATEGY_TAB_ID}, build ${BUILD_STAMP} UTC)`);

    return () => {
      for (const dispose of disposers) dispose();
    };
  });
}

/**
 * chip 上的标题:图标 + 名字。
 * @param localeSource - 语言面持有者(标题跟随语言)。
 * @param titleKey - 标题的字典 key(两个 tab 各一个)。
 * @param icon - 行内图标元素(与 guide 条目同一个图标)。
 * @returns 标题节点。
 */
function InvestTabTitle(localeSource: LocaleSource, titleKey: string, icon: ReactElement): ReactElement {
  return createElement('span', {
    className: 'dsh-invest-tab-title',
    style: { color: 'var(--dsw-alias-label-tertiary)', display: 'flex', flex: 'none', gap: '6px' },
  },
  icon,
  translateWith(localeSource, NAMESPACE, titleKey));
}

/*
 * 面板可见性:子插件(自选视窗)与核心自己的定时器都该按它停表。放在公开入口是
 * 因为「隐藏就停」这条纪律必须只有一处实现。
 */
export { observePanelVisibility, type PanelVisibility } from './panel-visibility.ts';
