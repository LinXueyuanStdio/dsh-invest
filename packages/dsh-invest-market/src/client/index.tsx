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
import { defaultDatasetCache } from './dataset-cache.ts';
import {
  boundTranslate,
  createLocaleSource,
  DICT_EN,
  DICT_ZH,
  NAMESPACE,
  translateWith,
  type LocaleSource,
} from './i18n.ts';
import { investOf, localeFaceOf, loggerOf } from './services.ts';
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
