/**
 * 浏览器半入口：把「行情」挂进核心导航组。
 *
 * ## 为什么是一级页面，不是第二个右侧栏 tab
 *
 * 核心的右侧栏 `invest` tab 里已经有一套导航组（首页/图表/自选/策略），
 * 子插件只需 `ctx.invest.nav.register` 加一项 —— 形状照宿主的
 * `sidebar.panellist`。给行情再开一个固定 tab 会多出一层 tab 条，而页面之间
 * 互相切走后没有常驻入口；所以这里与自选/资产同形。
 *
 * ## 静态 inject 为空
 *
 * 本插件不注册席位（不需要 `slots`），只动态注入 `locale` 与 `invest`。
 * 任何一个晚到或不存在都只降级：语言晚到时页面先用默认语言，invest 不在时
 * 页面不注册（没有数据面的页面没有意义）。
 *
 * @module dsh-invest-market/client
 */

import { createElement, type ReactElement } from 'react';
import { Activity } from 'lucide-react';
import type { InvestNavPageProps } from 'dsh-invest/client/service';
import { MarketSurface } from './components/market-surface.tsx';
import { ConstituentsTab } from './components/constituents-tab.tsx';
import { defaultDatasetCache } from './dataset-cache.ts';
import { indexCodeOfInstrument } from './instrument-link.ts';
import { registerDetailTabs } from './detail-tabs/registry.ts';
import {
  boundTranslate,
  createLocaleSource,
  DICT_EN,
  DICT_ZH,
  NAMESPACE,
  translateWith,
  type LocaleSource,
} from './i18n.ts';
import { instrumentDetailOf, investOf, localeFaceOf, loggerOf } from './services.ts';
import { ensureStyles } from './styles.ts';
import type { ClientCtx, MarketInvestService } from './types.ts';

/** 插件名（宿主 loader 诊断用）。 */
export const name = 'dsh-invest-market';

/** 导航页 id：同时是页面路径。 */
export const MARKET_NAV_ID = 'market';

/**
 * 导航顺序：home 0、chart/watchlist 20/30，行情放在首页之后、自选之前。
 * 数字只决定同组内的先后；平手保持注册顺序。
 */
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

    const offInvest = ctx.inject?.(['invest'], (injected) => {
      const invest = investOf(injected.get('invest'));
      if (invest === undefined) {
        log.warn?.('invest 未就绪或缺少 data/nav：行情页不注册。');
        return;
      }
      if (!invest.features.includes('datasets')) {
        log.warn?.('核心没有 datasets 能力：行情页不注册。');
        return;
      }
      if (investFace === invest) return;
      investFace = invest;
      navDispose?.();
      navDispose = undefined;
      disposeDetail();
      ensureStyles();
      try {
        navDispose = invest.nav.register({
          id: MARKET_NAV_ID,
          order: MARKET_NAV_ORDER,
          title: () => translateWith(localeSource, 'nav.title'),
          description: () => translateWith(localeSource, 'nav.description'),
          icon: (size, selected) => marketIcon(size, selected),
          component: (_props: InvestNavPageProps) => {
            ensureStyles();
            return createElement(MarketSurface, {
              data: invest.data,
              localeSource,
              cache: defaultDatasetCache,
              onOpenInstrument: (target) => {
                const face = instrumentDetailOf(invest);
                if (face === undefined) return;
                try {
                  void face.open({
                    instrumentId: target.instrumentId,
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
              },
              onRestartGuide: () => {
                const raw = injected.get('invest') as { onboarding?: { request?: () => void } } | undefined;
                raw?.onboarding?.request?.();
              },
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
      const detail = instrumentDetailOf(invest);
      if (detail === undefined || !invest.features.includes('instrumentDetailSlots')) return;
      try {
        detailDisposers.push(registerDetailTabs(
          detail,
          { data: invest.data, cache: defaultDatasetCache, localeSource },
          { warn: (message) => log.warn?.(message) },
        ));
        detailDisposers.push(detail.slots.registerTab({
          id: 'market:constituents',
          templates: ['index'],
          order: 15,
          title: () => translateWith(localeSource, 'detail.constituents'),
          when: (ctx) => indexCodeOfInstrument(ctx.target.instrumentId) !== undefined,
          render: (ctx) => createElement(ConstituentsTab, {
            data: invest.data,
            cache: defaultDatasetCache,
            localeSource,
            instrumentId: ctx.target.instrumentId,
            onOpenSymbol: (instrumentId) => { ctx.openSymbol(instrumentId); },
          }),
        }));
        if (typeof detail.slots.registerTabFilter === 'function') {
          detailDisposers.push(detail.slots.registerTabFilter({
            id: 'market:index-core-hide',
            templates: ['index'],
            when: (ctx) => indexCodeOfInstrument(ctx.target.instrumentId) !== undefined,
            hide: (tab) => tab.source === 'core',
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
      investFace = undefined;
      localeSource.set(undefined);
    };
  }, 'dsh-invest-market: client');
}

/** 供测试读取当前语言下的导航标题。 */
export function navTitleForTest(): string {
  return boundTranslate(localeSource.getSnapshot())('nav.title');
}
