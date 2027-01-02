/**
 * 浏览器半入口：把「行情」挂进核心导航组。
 *
 * ## 为什么是一级页面，不是第二个右侧栏 tab
 *
 * 核心的右侧栏 `invest` tab 里已经有一套导航组，
 * 子插件只需 `ctx.invest.nav.register` 加一项 —— 形状照宿主的
 * `sidebar.panellist`。给行情再开一个固定 tab 会多出一层 tab 条，而页面之间
 * 互相切走后没有常驻入口；所以这里与自选/资产同形。
 *
 * ## 静态 inject 为空
 *
 * 本插件不注册席位（不需要 `slots`），动态注入 `locale`、`invest` 与可选的首页账号入口。
 * 任何一个晚到或不存在都只降级：语言晚到时页面先用默认语言，invest 不在时
 * 页面不注册（没有数据面的页面没有意义）。
 *
 * @module dsh-invest-market/client
 */

import { createElement, useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Activity } from 'lucide-react';
import type { InvestNavPageProps, PageRenderProps } from 'dsh-invest/client/service';
import { LazyMarketSurface } from './lazy-market-surface.tsx';
import { indexCodeOfInstrument } from './instrument-link.ts';
import { registerDetailTabs } from './detail-tabs/registry.ts';
import { IndexFacts } from './detail-tabs/index-facts.tsx';
import { registerMarketTemplates } from './instrument-templates.tsx';
import { createMarketInstrumentPage, MARKET_INSTRUMENT_PAGE } from './pages/market-instrument-page.tsx';
import {
  boundTranslate,
  createLocaleSource,
  DICT_EN,
  DICT_ZH,
  NAMESPACE,
  translateWith,
  type LocaleSource,
} from './i18n.ts';
import { asRecord, createServiceSource, instrumentDetailOf, investOf, localeFaceOf, loggerOf, pagesOf } from './services.ts';
import { setMarketHistory, stripTrends } from './history.ts';
import { SCENE_INTRADAY_TRENDS } from '../shared/surface-scenes.ts';
import { PREDICTION_VENUES } from '../shared/prediction-scenes.ts';
import { ensureStyles } from './styles.ts';
import type { ClientCtx, MarketInvestService, OpenInstrumentTarget, PredictionRoute } from './types.ts';

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-market';

/** 导航页 id：同时是页面路径。 */
export const MARKET_NAV_ID = 'market';

/** 行情默认放在首页之后、自选之前。 */
export const MARKET_NAV_ORDER = 10;

/** 导航图标（选中时加粗，不换字形）。 */
function marketIcon(size: number, selected: boolean): ReactElement {
  return createElement(Activity, {
    size,
    strokeWidth: selected ? 2.2 : 1.75,
    'aria-hidden': true,
    style: { flex: 'none' },
  });
}

/** 语言面的持有者（服务可能晚到）。 */
const localeSource: LocaleSource = createLocaleSource();

/**
 * 插件入口。
 * @param ctx - 浏览器半 context。
 */
export function apply(ctx: ClientCtx): void {
  const log = loggerOf(ctx);
  type AccountButton = (props: Pick<InvestNavPageProps, 'locale' | 'sessionId' | 'workspace'>) => ReactElement;
  const account = createServiceSource<AccountButton>();
  const injections: Array<{ dispose?: () => void }> = [];

  ctx.effect(() => {
    let localeDispose: (() => void) | undefined;
    let navDispose: (() => void) | undefined;
    let localeFace: unknown;
    let investFace: MarketInvestService | undefined;
    /**
     * 详情页插槽的撤销函数。它们与导航页不是同一个生命周期：详情页可以在没有
     * 导航页时单独存在（旧宿主），所以各存一份，重挂时只撤自己那几条。
     */
    let detailDisposers: Array<() => void> = [];
    const disposeDetail = (): void => {
      for (const dispose of detailDisposers.reverse()) {
        try {
          dispose();
        } catch {
          /* 已撤销 */
        }
      }
      detailDisposers = [];
    };

    const offLocale = ctx.inject?.(['locale'], (injected) => {
      const face = localeFaceOf(injected.get('locale'));
      if (face === undefined) {
        log.warn?.('locale 到了但形状不符：行情页先用默认语言。');
        return;
      }
      if (localeFace === face) return;
      localeFace = face;
      localeDispose?.();
      localeDispose = undefined;
      localeSource.set(face);
      try {
        localeDispose = face.register(NAMESPACE, { zh: DICT_ZH, en: DICT_EN });
      } catch (error) {
        log.warn?.(`语言字典注册被拒：${error instanceof Error ? error.message : String(error)}`);
      }
    });
    if (offLocale !== undefined) injections.push(offLocale);

    const offHome = ctx.inject?.(['investHome'], (injected) => {
      const button = asRecord(injected.get('investHome'))?.['AccountButton'];
      if (typeof button !== 'function') return;
      account.set(button as AccountButton);
      return () => {
        if (account.getSnapshot() === button) account.set(undefined);
      };
    });
    if (offHome !== undefined) injections.push(offHome);

    const offInvest = ctx.inject?.(['invest'], (injected) => {
      const invest = investOf(injected.get('invest'));
      if (invest === undefined) {
        log.warn?.('invest 未就绪或缺少 data/nav：行情页不注册。');
        return;
      }
      if (!invest.features.includes('datasets') || !invest.features.includes('scenes')) {
        log.warn?.('核心缺少 datasets / scenes 能力：行情页不注册。');
        return;
      }
      if (investFace === invest) return;
      investFace = invest;
      setMarketHistory(invest.history);
      // 核心的 24h 最后一帧快照也只留标量；points 的持久副本在历史库。
      invest.data.setSnapshotTransform?.(SCENE_INTRADAY_TRENDS, stripTrends);
      navDispose?.();
      navDispose = undefined;
      disposeDetail();
      ensureStyles();

      /*
       * 详情页归核心的页面栈（D-18），与首页的卡片详情同一条路：留在投资面板里、
       * 带返回键、Esc 可退。旧宿主没有 `pages` 时退回窗口级浮层 —— 宁可整窗，
       * 也不要「点了没反应」。
       */
      const detail = instrumentDetailOf(invest);
      const pages = pagesOf(invest);
      let pageOpenable = false;
      if (detail !== undefined && pages !== undefined) {
        try {
          detailDisposers.push(pages.register({
            kind: MARKET_INSTRUMENT_PAGE,
            component: createMarketInstrumentPage(detail, localeSource, () => ({
              sceneSelection: invest.sceneSelection, preferences: invest.preferences, seat: pages.seat(),
            })),
          }));
          pageOpenable = true;
        } catch (error) {
          log.warn?.(`详情页注册被拒：${error instanceof Error ? error.message : String(error)}`);
        }
      }
      /*
       * `retainSeat` 是「两个席位都承载整页」的核心版本标记：旧核心的页面栈只在
       * 右栏 tab 渲染，从全局面板压进去会「点了没反应」，那种情况仍退回窗口级浮层。
       */
      const pagesCarryMainSeat = pages !== undefined
        && typeof (pages as { readonly retainSeat?: unknown }).retainSeat === 'function';
      const openInstrument = (target: OpenInstrumentTarget, seat?: 'tab' | 'main'): void => {
        if (pageOpenable && pages !== undefined && (seat !== 'main' || pagesCarryMainSeat)) {
          try {
            pages.open({
              kind: MARKET_INSTRUMENT_PAGE,
              params: {
                ...(target.venue === undefined ? {} : { venue: target.venue }),
                ...(target.ticker === undefined ? {} : { ticker: target.ticker }),
                ...(target.market === undefined ? {} : { market: target.market }),
                ...(target.predictionRows === undefined ? {} : { predictionRows: target.predictionRows }),
                ...(target.template === undefined ? {} : { template: target.template }),
                ...(target.name === undefined ? {} : { name: target.name }),
                ...(target.assetClass === undefined ? {} : { assetClass: target.assetClass }),
                ...(target.price === undefined ? {} : { price: target.price }),
                ...(target.changePct === undefined ? {} : { changePct: target.changePct }),
              },
              title: target.name ?? target.ticker,
            });
            return;
          } catch {
            /* 注册被撤/栈不可用：落回浮层 */
          }
        }
        if (detail === undefined) return;
        try {
          void detail.open({
            ...(target.market === 'prediction' ? { tab: 'core:profile' } : {}),
            ...(target.venue === undefined ? {} : { venue: target.venue }),
            ...(target.ticker === undefined ? {} : { ticker: target.ticker }),
            ...(target.market === undefined ? {} : { market: target.market }),
            ...(target.predictionRows === undefined ? {} : { predictionRows: target.predictionRows }),
            ...(target.template === undefined ? {} : { template: target.template }),
            ...(target.assetClass === undefined ? {} : { assetClass: target.assetClass as never }),
            ...(target.name === undefined ? {} : { name: target.name }),
            ...(target.price === undefined && target.changePct === undefined
              ? {}
              : { quoteHint: { price: target.price, changePct: target.changePct } }),
          }).catch(() => undefined);
        } catch {
          /* 没有会话/详情未就绪：卡片仍然是一张可读的行情卡 */
        }
      };

      const predictionKind = 'market:prediction';
      let openPrediction: ((params: PredictionRoute) => void) | undefined;
      if (pages) {
        try {
          detailDisposers.push(pages.register({
            kind: predictionKind,
            component: ({ params, back, t }: PageRenderProps<PredictionRoute>) =>
              createElement(LazyMarketSurface, {
                sceneSelection: invest.sceneSelection, preferences: invest.preferences, seat: pages.seat(),
                data: invest.data, localeSource, predictionPage: { route: params, back, coreT: t },
                onOpenInstrument: openInstrument,
              }),
          }));
          openPrediction = (params) => pages.open({
            kind: predictionKind, params, title: translateWith(localeSource, 'prediction.' + params.venue),
          });
        } catch (error) {
          log.warn?.(`预测市场页注册失败：${String(error)}`);
        }
      }

      type HeatParams = { mode: 'world' | 'stocks' | 'boards'; industry?: string };
      const heatKind = 'market:heatmap';
      const openHeat = (mode: HeatParams['mode'], title: string, industry?: string): void => {
        pages?.open({ kind: heatKind, title, params: { mode, ...(industry !== undefined && { industry }) } });
      };
      let heatReady = false;
      if (pages) {
        try {
          detailDisposers.push(pages.register({
            kind: heatKind,
            component: ({ params, back, t }: PageRenderProps<HeatParams>) =>
              createElement(LazyMarketSurface, {
                sceneSelection: invest.sceneSelection, preferences: invest.preferences, seat: pages.seat(),
                data: invest.data, localeSource, heatPage: { ...params, back, coreT: t },
                onOpenInstrument: openInstrument, onHeat: openHeat,
              }),
          }));
          heatReady = true;
        } catch (error) {
          log.warn?.(`热力图注册失败：${String(error)}`);
        }
      }

      try {
        navDispose = invest.nav.register({
          id: MARKET_NAV_ID,
          order: MARKET_NAV_ORDER,
          title: () => translateWith(localeSource, 'nav.title'),
          description: () => translateWith(localeSource, 'nav.description'),
          icon: (size, selected) => marketIcon(size, selected),
          component: function MarketPage(navProps: InvestNavPageProps) {
            const Account = useSyncExternalStore(account.subscribe, account.getSnapshot, account.getSnapshot);
            const [preferredMarkets, setPreferredMarkets] = useState<readonly string[]>([]);
            // 与行情正文并行读取。缺少引导能力或读取失败时仍可直接浏览全球行情。
            useEffect(() => {
              const onboarding = invest.onboarding;
              if (typeof onboarding?.readPreferredMarkets !== 'function') return;
              let live = true;
              void onboarding.readPreferredMarkets().then((markets) => {
                if (live) setPreferredMarkets(markets);
              }).catch(() => {});
              return () => { live = false; };
            }, []);
            ensureStyles();
            return createElement(LazyMarketSurface, {
              data: invest.data, sceneSelection: invest.sceneSelection,
              preferences: invest.preferences, seat: navProps.seat,
              preferredMarkets,
              localeSource,
              symbolT: navProps.t,
              ...(openPrediction && (navProps.seat !== 'main' || pagesCarryMainSeat) && { onPrediction: openPrediction }),
              ...(heatReady && (navProps.seat !== 'main' || pagesCarryMainSeat) && { onHeat: openHeat }),
              account: Account && createElement(Account, {
                ...(navProps.locale === undefined ? {} : { locale: navProps.locale }),
                ...(navProps.sessionId === undefined ? {} : { sessionId: navProps.sessionId }),
                ...(navProps.workspace === undefined ? {} : { workspace: navProps.workspace }),
              }),
              onOpenInstrument: (target) => { openInstrument(target, navProps.seat); },
              onRestartGuide: () => { invest.onboarding?.request?.(); },
            });
          },
        });
      } catch (error) {
        log.warn?.(`行情页注册被拒：${error instanceof Error ? error.message : String(error)}`);
      }

      /*
       * 指数详情页的「成分股」tab。它挂在核心的插槽上，不另造详情页；数据仍走
       * `invest.data` 的 dataset 推送（`eastmoney:index-constituents`）。
       *
       * 沪深指数的核心 tab（资讯/简况/公告/盘口）对指数没有意义，而且东财/巨潮
       * 的 `accepts` 会把 `sh000001` 当成个股 000001 —— 不藏掉就会画成平安银行。
       * 所以只在「我们确实提供成分股」的标的上替换这一组 tab。
       */
      if (detail === undefined) return;
      /*
       * 两个模板（板块 / 全球资产）只属于本插件，与 tab 插槽能力无关：即使宿主没有
       * `instrumentDetailSlots`，整页详情也要能选中它们。
       */
      try {
        detailDisposers.push(registerMarketTemplates(detail.templates, localeSource, {
          data: invest.data,
          openInstrument,
        }));
      } catch (error) {
        log.warn?.(`行情模板注册被拒：${error instanceof Error ? error.message : String(error)}`);
      }
      if (!invest.features.includes('instrumentDetailSlots')) return;
      try {
        detailDisposers.push(registerDetailTabs(
          detail,
          {
            data: invest.data,
            localeSource,
            // 详情 tab 里点成分股/持仓：压进同一页面栈，返回回到指数/ETF 页。
            openInstrument: (target) => { openInstrument(target); },
          },
          { warn: (message) => log.warn?.(message) },
        ));
        if (typeof detail.slots.registerFact === 'function') {
          detailDisposers.push(detail.slots.registerFact({
            id: 'market:index-facts',
            order: 20,
            render: (ctx) => createElement(IndexFacts, {
              ctx,
              data: invest.data,
              localeSource,
            }),
          }));
        }
        if (typeof detail.slots.registerTabFilter === 'function') {
          detailDisposers.push(detail.slots.registerTabFilter({
            id: 'market:index-core-hide',
            templates: ['index'],
            when: (ctx) => indexCodeOfInstrument(ctx.target) !== undefined,
            hide: (tab) => tab.source === 'core',
          }));
          // 三家事件详情都提供简况，不提供资讯。42.space 也没有盘口推送。
          detailDisposers.push(detail.slots.registerTabFilter({
            id: 'market:prediction-sections',
            when: ({ target }) => target.market === 'prediction'
              && PREDICTION_VENUES.some((venue) => venue === target.venue),
            hide: (tab, { target }) => tab.id === 'core:news'
              || (tab.id === 'core:depth' && target.venue === 'fortytwo'),
          }));
        }
      } catch (error) {
        log.warn?.(`成分股 tab 注册被拒：${error instanceof Error ? error.message : String(error)}`);
      }
    });
    if (offInvest !== undefined) injections.push(offInvest);

    return () => {
      for (const injection of injections) {
        try {
          injection.dispose?.();
        } catch {
          /* 已撤销 */
        }
      }
      injections.length = 0;
      navDispose?.();
      navDispose = undefined;
      disposeDetail();
      localeDispose?.();
      localeDispose = undefined;
      localeFace = undefined;
      investFace?.data.setSnapshotTransform?.(SCENE_INTRADAY_TRENDS, undefined);
      investFace = undefined;
      setMarketHistory(undefined);
      localeSource.set(undefined);
    };
  }, 'dsh-invest-market: client');
}

/** 供测试读取当前语言下的导航标题。 */
export function navTitleForTest(): string {
  return boundTranslate(localeSource.getSnapshot())('nav.title');
}
