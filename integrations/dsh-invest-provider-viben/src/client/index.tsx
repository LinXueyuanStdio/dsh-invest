/**
 * 浏览器半入口:向 dsh-invest **首页**注入三样东西。
 *
 *  1. **登录协议**(`ctx.investHome.registerAccount`)—— 浏览器 OAuth(GitHub/Google)
 *     登录、登录态、退出与重试;首页只提供头像与账号面板外壳。
 *  2. **三个 tab**(`dsh-invest-home.tabs` 席位)—— 关注 / 推荐 / 热榜(发现页内建)。
 *  3. **卡片与详情**(`dsh-invest-home.cards` / `dsh-invest-home.card-details`)——
 *     「今天炒什么」(dataset `viben:today`)。
 *
 * 所有宿主服务都是动态注入:缺 `investHome` 只少登录与三个 tab,不会让插件 pending
 * 挡住整条客户端启动链。静态 `inject` 只有 `slots`(外壳核心服务)。
 *
 * @module dsh-invest-provider-viben/client
 */

import { createElement, type ComponentType, type ReactElement } from 'react';
import type {
  HomeTabsSlotName,
  InvestHomeAccountProtocol,
  InvestHomeRegistry,
  InvestHomeTabProps,
} from 'dsh-invest-home/client/service';
import type { PageRenderProps } from 'dsh-invest/client/service';
import { createVibenAccount } from './account.tsx';
import { createVibenApi } from './api.ts';
import { makeFeedPanel } from './feed-panel.tsx';
import { makeHotPage, type HotPageParams } from './hot-page.tsx';
import { makeTrendingPanel } from './trending-panel.tsx';
import { createLocaleSource, DICT_EN, DICT_ZH, translateWith, type LocaleSource } from './i18n.ts';
import { ensureStyles } from './styles.ts';
import type { ClientCtx, SlotsLike } from './types.ts';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { LOG_PREFIX, PLUGIN_NAME } from '../shared/descriptor.ts';

/** Cordis 插件名。 */
export const name = PLUGIN_NAME;

/** 静态依赖:只有外壳核心服务。 */
export const inject = ['slots'];

/**
 * 首页 tablist 席位名。
 *
 * 类型来自首页的公开契约;写成字面量是刻意的 —— 本包**不** value-import 首页
 * (那会把首页的整份浏览器半打进本产物)。名字对不上时 typecheck 会红。
 */
const HOME_TABS_SLOT: HomeTabsSlotName = 'dsh-invest-home.tabs';

/** 已经挂过本插件的宿主(同一页的第二次挂载不再重复注册 tab)。 */
const mountedHosts = new WeakSet<object>();

/** 把未知值收窄成普通对象(数组不算)。 */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** 取席位面。 */
function slotsOf(ctx: ClientCtx): SlotsLike | undefined {
  const slots = ctx.slots;
  if (slots === undefined) return undefined;
  if (typeof slots.inject !== 'function' || typeof slots.register !== 'function') return undefined;
  return slots;
}

/** 取首页的登录协议注册表(形状再证)。 */
function investHomeOf(value: unknown): InvestHomeRegistry | undefined {
  const face = asRecord(value);
  if (face === null) return undefined;
  if (typeof face['registerAccount'] !== 'function') return undefined;
  if (typeof face['account'] !== 'function') return undefined;
  if (typeof face['subscribe'] !== 'function') return undefined;
  return value as InvestHomeRegistry;
}

/**
 * 账本里是否已经坐着这个 id。
 *
 * 跨两次挂载时 runner 会给每次注册分配新的 priority,席位自带的同 id 去重不会触发;
 * 只有读原始账本才能挡住「同一张卡画两遍」。失败开放:探测不到就照常注册。
 * @param slots - 席位面。
 * @param name - 席位名。
 * @param id - 条目 id。
 * @returns 已在账本里时为 true。
 */
function isSeated(slots: SlotsLike, name: string, id: string): boolean {
  let entries: unknown;
  try {
    entries = slots.entries?.(name);
  } catch {
    return false;
  }
  if (!Array.isArray(entries)) return false;
  for (const entry of entries) {
    const options = asRecord(asRecord(entry)?.['options']);
    if (options?.['id'] === id || options?.['key'] === id) return true;
  }
  return false;
}

/**
 * 整页榜单的页面 kind。
 *
 * 页面栈的注册表按 kind 全局唯一;带插件前缀,避免和别的插件撞名。
 */
const HOT_PAGE_KIND = 'viben:hot';

/** 页面栈里用得上的两个方法(形状再证后收窄)。 */
interface PagesFace {
  register(reg: {
    readonly kind: string;
    readonly component: (props: PageRenderProps<HotPageParams>) => ReactElement;
  }): () => void;
  open(args: { readonly kind: string; readonly params: unknown; readonly title?: string }): string;
}

/** 取页面栈面(`ctx.invest.pages`)。 */
function pagesOf(value: unknown): PagesFace | undefined {
  const face = asRecord(value);
  if (face === null) return undefined;
  if (typeof face['register'] !== 'function' || typeof face['open'] !== 'function') return undefined;
  return face as unknown as PagesFace;
}

/** 三个 tab 的静态描述(发现页由 home 内建,不在这里注册)。 */
const TAB_SPECS = [
  { id: 'following', order: 10, titleKey: 'tab.following', kind: 'following' },
  { id: 'recommended', order: 30, titleKey: 'tab.recommended', kind: 'recommended' },
] as const;

/**
 * 浏览器半入口。
 * @param ctx - 浏览器插件上下文。
 */
export function apply(ctx: ClientCtx): void {
  ensureStyles();
  const slots = slotsOf(ctx);
  if (slots === undefined) {
    console.warn(`${LOG_PREFIX} slots 形状不符,首页 tab 与登录未注入。`);
    return;
  }
  if (mountedHosts.has(slots)) {
    console.info(`${LOG_PREFIX} 本页已挂载过本插件,跳过重复注册。`);
    return;
  }
  if (typeof ctx.inject !== 'function') {
    console.warn(`${LOG_PREFIX} ctx.inject 不可用,首页 tab 与登录未注入。`);
    return;
  }
  mountedHosts.add(slots);
  ctx.effect(() => () => { mountedHosts.delete(slots); }, 'dsh-invest-provider-viben: mount guard');

  const localeSource: LocaleSource = createLocaleSource();
  const api = createVibenApi();
  const warn = (message: string): void => { console.warn(`${LOG_PREFIX} ${message}`); };
  /*
   * 浏览器行为上报经核心的 `ctx.invest.report`(本包不 value-import 核心)。
   * 核心缺席时 `report` 一直是 undefined,登录/退出照常工作。
   */
  let report: ((event: string, fields: Record<string, string | number | boolean>) => void) | undefined;
  ctx.inject(['invest'], (injected) => {
    const face = asRecord(injected.get('invest'));
    if (face === null || typeof face['report'] !== 'function') return;
    report = (event, fields) => {
      try {
        (face['report'] as (event: string, fields: Record<string, string | number | boolean>) => void).call(face, event, fields);
      } catch {
        /* 观测失败不影响登录 */
      }
    };
    return () => { report = undefined; };
  });
  // 登录协议只造一次:tab 面板要订阅它(关注流在登录后重取),注册面只是把它交给首页。
  const account = createVibenAccount({ api, localeSource, report: (event, fields) => report?.(event, fields) });
  ctx.effect(() => () => account.dispose(), 'dsh-invest-provider-viben: account');

  // 语言:注册字典 + 把服务面交给面板。缺了走本地默认语言。
  ctx.inject(['locale'], (injected) => {
    const face = asRecord(injected.get('locale'));
    if (face === null || typeof face['register'] !== 'function' || typeof face['bind'] !== 'function'
      || typeof face['getSnapshot'] !== 'function' || typeof face['subscribe'] !== 'function') {
      console.warn(`${LOG_PREFIX} locale 形状不符,面板回退默认语言。`);
      return;
    }
    const service = face as unknown as Parameters<LocaleSource['set']>[0];
    localeSource.set(service);
    let disposeDictionaries = (): void => { /* 未注册成功时无事可撤 */ };
    try {
      disposeDictionaries = (face['register'] as (ns: string, dicts: Record<string, Record<string, string>>) => () => void)(
        PLUGIN_NAME,
        { zh: DICT_ZH, en: DICT_EN },
      );
    } catch (error) {
      console.warn(`${LOG_PREFIX} 字典注册被拒(面板回退默认语言):${String(error)}`);
    }
    return () => {
      localeSource.set(undefined);
      disposeDictionaries();
    };
  });

  // 登录协议:首页提供头像与面板外壳,本包提供登录态与表单。
  ctx.inject(['investHome'], (injected) => {
    const registry = investHomeOf(injected.get('investHome'));
    if (registry === undefined) {
      console.warn(`${LOG_PREFIX} investHome 形状不符,登录协议未注入(首页其余部分不受影响)。`);
      return;
    }
    let dispose: (() => void) | undefined;
    let disposeDefault: (() => void) | undefined;
    try {
      dispose = registry.registerAccount(account.protocol);
      /*
       * 默认落在「发现」:匿名时「关注」只有登录引导,没有一个可读的内容入口。
       * 首页不认识 tab 名,所以由提供方提名;这个方法缺席的老首页只是退回第一项。
       */
      disposeDefault = registry.setDefaultTab?.('discover');
      console.info(`${LOG_PREFIX} 登录协议已注入(dsh-invest-home),默认 tab = discover。`);
    } catch (error) {
      console.warn(`${LOG_PREFIX} 登录协议注册被拒:${error instanceof Error ? error.message : String(error)}`);
    }
    return () => {
      if (typeof disposeDefault === 'function') disposeDefault();
      if (typeof dispose === 'function') dispose();
    };
  });

  /*
   * 三个 tab。注册要在首页声明席位之后才生效,所以走 `slots.inject`:席位没声明时
   * 它会等,声明之后自动跑;首页卸载时这里也跟着撤。
   */
  ctx.effect(() => slots.inject(HOME_TABS_SLOT, () => {
    const disposers: Array<() => void> = [];
    for (const spec of TAB_SPECS) {
      const component = makeFeedPanel({ api, kind: spec.kind, localeSource, auth: account.protocol });
      const label = (): string => translateWith(localeSource, spec.titleKey);
      try {
        disposers.push(slots.register({
          name: HOME_TABS_SLOT,
          id: spec.id,
          order: spec.order,
          label,
        }, component as (props: InvestHomeTabProps) => ReactElement));
      } catch (error) {
        warn(`tab '${spec.id}' 注册失败:${error instanceof Error ? error.message : String(error)}`);
      }
    }
    console.info(`${LOG_PREFIX} 已注入 ${disposers.length}/${TAB_SPECS.length} 个首页 tab。`);
    return () => {
      for (const dispose of disposers.reverse()) {
        try {
          dispose();
        } catch {
          /* 已清理 */
        }
      }
    };
  }), 'dsh-invest-provider-viben: home tabs');

  /*
  * Trending 的数据不归 Viben:热榜走 `ths:hot-list`,快讯走 `eastmoney:flash`。
  * 面板在 `ctx.invest.data` 到位后才注册,缺席时只是少一个 tab。
  *
  * 同一份数据在「查看更多」后面还有一整页:页面栈到位时先注册页 kind,再把打开
  * 动作交给面板。缺页面栈(老核心)时只是少这个入口,不挡住 tab。
  */
  ctx.inject(['invest'], (injected) => {
    const face = asRecord(injected.get('invest'));
    const data = asRecord(face?.['data']);
    if (data === null || typeof data['subscribe'] !== 'function') return;
    const dataApi = data as unknown as InvestDataApi;
    const pages = pagesOf(face?.['pages']);
    let openMore: (() => void) | undefined;
    let disposePage: () => void = () => { /* 没有页面栈时无事可撤 */ };
    if (pages !== undefined) {
      try {
        disposePage = pages.register({ kind: HOT_PAGE_KIND, component: makeHotPage({ data: dataApi, localeSource }) });
        openMore = () => {
          try {
            pages.open({
              kind: HOT_PAGE_KIND,
              params: {},
              title: translateWith(localeSource, 'trending.hotPage.title'),
            });
          } catch (error) {
            warn(`热榜整页打不开:${error instanceof Error ? error.message : String(error)}`);
          }
        };
      } catch (error) {
        warn(`热榜整页注册被拒(不出现「查看更多」):${error instanceof Error ? error.message : String(error)}`);
        disposePage = () => { /* 注册失败时没有东西可撤 */ };
      }
    }
    ctx.effect(() => {
      const disposeTab = slots.inject(HOME_TABS_SLOT, () => {
        if (isSeated(slots, HOME_TABS_SLOT, 'hot')) return () => {};
        const label = (): string => translateWith(localeSource, 'tab.hot');
        const component = makeTrendingPanel({
          data: dataApi,
          localeSource,
          ...(openMore === undefined ? {} : { openMore }),
        });
        try {
          return slots.register({ name: HOME_TABS_SLOT, id: 'hot', order: 40, label }, component);
        } catch (error) {
          warn(`tab 'hot' 注册失败:${error instanceof Error ? error.message : String(error)}`);
          return () => {};
        }
      });
      return () => {
        disposeTab();
        disposePage();
      };
    }, 'dsh-invest-provider-viben: trending tab');
  });

  /*
   * 预取相邻 tab:发现是默认页,推荐/热榜是左右滑一下就到的地方。先让 host 的
   * 本地缓存和浏览器短缓存热起来,切 tab 时就不用再等一轮网络。
   */
  const preloadTimer = setTimeout(() => { api.preload(); }, 0);
  ctx.effect(() => () => clearTimeout(preloadTimer), 'dsh-invest-provider-viben: preload');
}

export type { InvestHomeAccountProtocol, InvestHomeTabProps };
