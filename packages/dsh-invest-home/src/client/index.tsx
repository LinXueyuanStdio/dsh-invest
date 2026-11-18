/**
 * 浏览器半入口:核心「投资」tab 里的**首页**一级页面,以及它对外开的两样东西。
 *
 * ## 首页是导航组里的一项,不是独立 tab
 *
 * 与自选/资产同形:通过 `ctx.invest.nav.register` 挂进核心的导航组,order 0 ——
 * 它是打开投资面板时的默认落点。本包不注册右侧栏 tab,也不抢宿主的任何席位。
 *
 * ## 对外两样
 *
 *  · **tablist 席位** `dsh-invest-home.tabs`(list):下游插件注册 tab 条目,
 *    首页自己画 tablist 与面板;
 *  · **登录协议服务** `ctx.investHome`:下游插件注册「登录态 + 登录表单」,
 *    首页提供头像与面板外壳。缺了它首页仍然完整 —— 只是说「还没有登录方式」。
 *
 * ## 静态 inject 只有 `slots`
 *
 * 与核心同一条判据:`slots` 是外壳核心服务,任何部署都有;`locale` / `invest`
 * 都可能晚到或不存在,一律动态注入 + 形状再证。缺了只降级。
 *
 * @module dsh-invest-home/client
 */

import { createElement, type ReactElement } from 'react';
import { House } from 'lucide-react';
import type { InvestNavPageProps } from 'dsh-invest/client/service';
import { createInvestHomeRegistry, type InvestHomeRegistry } from './account.ts';
import {
  HOME_NAV_ID,
  HOME_SLOT_OWNER_ID,
  HOME_TABS_SLOT,
  NAMESPACE,
  OVERLAY_SLOT,
} from './constants.ts';
import { HomePage } from './components/home-page.tsx';
import {
  createLocaleSource,
  DICT_EN,
  DICT_ZH,
  translateWith,
  type LocaleSource,
} from './i18n.ts';
import { localeFaceOf, navFaceOf, slotsOf } from './services.ts';
import { entrySeated } from './slots.ts';
import { ensureStyles } from './styles.ts';
import type { ClientCtx, SlotsLike } from './types.ts';

/** Cordis 插件名。 */
export const name = 'dsh-invest-home';

/** 静态依赖:只有外壳核心服务。 */
export const inject = ['slots'];

/**
 * 已经挂过本插件的**宿主**。
 *
 * client-plugin runner 会为每一次注册分配新的 shadowing priority,席位账本自带的
 * 同 id 去重跨两次挂载永远不触发。这里拿 `ctx.slots` 当键:同一页的第二次挂载共享
 * 同一个 slots 服务,而不同页/不同宿主替身各有自己的 slots 对象。
 */
const mountedHosts = new WeakSet<object>();

/** 首页图标(行内图标库组件,不依赖宿主图标包)。 */
function homeIcon(size: number, selected: boolean): ReactElement {
  if (selected) {
    return createElement('svg', {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'currentColor',
      'aria-hidden': 'true',
      focusable: 'false',
      style: { flex: 'none' },
    }, createElement('path', {
      fillRule: 'evenodd',
      d: 'M11.3 1.8a1 1 0 0 1 1.4 0l9 8.1a1 1 0 0 1-1.4 1.5L19 10.3V20a2 2 0 0 1-2 2h-3.5v-5.5a1.5 1.5 0 0 0-3 0V22H7a2 2 0 0 1-2-2v-9.7l-1.3 1.1a1 1 0 1 1-1.4-1.5l9-8.1Z',
    }));
  }
  return createElement(House, {
    size,
    strokeWidth: 1.75,
    'aria-hidden': 'true',
    style: { flex: 'none' },
  });
}

/**
 * 造导航页组件。
 * @param deps - 席位面、登录协议注册表与语言面。
 * @returns 导航页组件。
 */
function makeHomeNavPage(deps: {
  readonly slots: SlotsLike;
  readonly registry: InvestHomeRegistry;
  readonly localeSource: LocaleSource;
  readonly onRestartGuide?: () => void;
}): (props: InvestNavPageProps) => ReactElement {
  return function HomeNavPage(props: InvestNavPageProps): ReactElement {
    return createElement(HomePage, {
      slots: deps.slots,
      registry: deps.registry,
      localeSource: deps.localeSource,
      ...(props.locale === undefined ? {} : { locale: props.locale }),
      ...(props.sessionId === undefined ? {} : { sessionId: props.sessionId }),
      ...(props.workspace === undefined ? {} : { workspace: props.workspace }),
      ...(deps.onRestartGuide === undefined ? {} : { onRestartGuide: deps.onRestartGuide }),
    });
  };
}

/**
 * 声明 tablist 席位。
 *
 * 挂到宿主的 `shell.overlay` 上:那是一个 list 席位(宿主一定有),条目本身返回
 * `null`、什么都不画,只把子席位写进 `children` 表。宿主的席位核心要求「先声明后
 * 注册」,而首页不是宿主画的席位 —— 这是在不改核心/不占席位的前提下拿到一张空表
 * 的办法。
 *
 * 失败只告警:首页仍能渲染自己的空状态,只是下游注入不进来。
 * @param ctx - 插件 context。
 * @param slots - 席位面。
 * @param warn - 诊断出口。
 */
function declareTabsSlot(ctx: ClientCtx, slots: SlotsLike, warn: (message: string) => void): void {
  try {
    ctx.effect(() => slots.inject(OVERLAY_SLOT, () => {
      if (entrySeated(slots, OVERLAY_SLOT, HOME_SLOT_OWNER_ID)) return undefined;
      try {
        return slots.register({
          name: OVERLAY_SLOT,
          id: HOME_SLOT_OWNER_ID,
          children: {
            [HOME_TABS_SLOT]: { kind: 'list', scope: 'root' },
          },
        }, () => null);
      } catch (error) {
        warn(`tablist 席位声明被拒(下游注入不可用):${error instanceof Error ? error.message : String(error)}`);
        return undefined;
      }
    }), 'dsh-invest-home: tabs slot');
  } catch (error) {
    warn(`tablist 席位注入失败(下游注入不可用):${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * 浏览器半入口。
 * @param ctx - 浏览器插件上下文。
 */
export function apply(ctx: ClientCtx): void {
  ensureStyles();
  const slots = slotsOf(ctx);
  if (slots === undefined) {
    console.warn('[dsh-invest-home] slots 形状不符,首页未注册。');
    return;
  }
  if (mountedHosts.has(slots)) {
    console.info('[dsh-invest-home] 本页已挂载过本插件,跳过重复注册。');
    return;
  }
  if (typeof ctx.inject !== 'function') {
    console.warn('[dsh-invest-home] ctx.inject 不可用,首页未注册。');
    return;
  }
  mountedHosts.add(slots);
  ctx.effect(() => () => { mountedHosts.delete(slots); }, 'dsh-invest-home: mount guard');

  const localeSource: LocaleSource = createLocaleSource();
  const t = (key: string, params?: Record<string, string | number>): string =>
    translateWith(localeSource, key, params);
  const warn = (message: string): void => { console.warn(`[dsh-invest-home] ${message}`); };
  const registry = createInvestHomeRegistry(warn);

  /*
   * 登录协议服务:交给下游插件。provide 失败只意味着下游挂不上来 —— 首页仍然
   * 完整(头像照画,面板照开),所以只报一句、不抛。
   */
  if (typeof ctx.provide !== 'function') {
    console.warn('[dsh-invest-home] ctx.provide 不可用,下游插件拿不到 ctx.investHome(首页不受影响)。');
  } else {
    try {
      ctx.provide('investHome', registry);
    } catch (error) {
      console.warn(`[dsh-invest-home] ctx.investHome 注册被拒(下游插件挂不上来):${String(error)}`);
    }
  }

  declareTabsSlot(ctx, slots, warn);

  // 语言:注册字典 + 把服务面交给界面。缺了走本地默认语言。
  ctx.inject(['locale'], (injected) => {
    const face = localeFaceOf(injected.get('locale'));
    if (face === undefined) {
      console.warn('[dsh-invest-home] locale 形状不符,界面回退默认语言。');
      return;
    }
    localeSource.set(face);
    let disposeDictionaries = (): void => { /* 未注册成功时无事可撤 */ };
    try {
      disposeDictionaries = face.register(NAMESPACE, { zh: DICT_ZH, en: DICT_EN });
    } catch (error) {
      console.warn(`[dsh-invest-home] 字典注册被拒(界面回退默认语言):${String(error)}`);
    }
    return () => {
      localeSource.set(undefined);
      disposeDictionaries();
    };
  });

  // 导航组:首页是第一个一级页面。
  ctx.inject(['invest'], (injected) => {
    const invest = navFaceOf(injected.get('invest'));
    if (invest === undefined) {
      console.warn('[dsh-invest-home] invest 形状不符,首页挂不进导航组。');
      return;
    }
    if (!invest.features.includes('nav')) {
      console.warn('[dsh-invest-home] 核心没有 nav 能力面:首页挂不进导航组。');
      return;
    }
    try {
      const dispose = invest.nav.register({
        id: HOME_NAV_ID,
        order: 0,
        title: () => t('nav.title'),
        description: () => t('nav.description'),
        icon: (size: number, selected) => homeIcon(size, selected),
        component: makeHomeNavPage({
          slots,
          registry,
          localeSource,
          onRestartGuide: () => {
            const raw = injected.get('invest') as { onboarding?: { request?: () => void } } | undefined;
            raw?.onboarding?.request?.();
          },
        }),
      });
      console.info(`[dsh-invest-home] 首页已注册到导航组(${HOME_NAV_ID})。`);
      return dispose;
    } catch (error) {
      console.warn(`[dsh-invest-home] 首页注册被拒:${String(error)}`);
      return;
    }
  });
}

export type { InvestNavPageProps };
