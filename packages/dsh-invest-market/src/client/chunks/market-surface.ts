/**
 * 行情页正文的按需 chunk 入口。
 *
 * 父 bundle 只保留导航、命令、设置这些必须在启动时注册的薄壳；页面组件树
 * （表格、分时、板块、排行……）在第一次打开行情页时由 `require.async` 取回。
 *
 * @module dsh-invest-market/client/chunks/market-surface
 */

import { createElement } from 'react';
import { MarketSurface as Tabs, type MarketSurfaceProps } from '../components/market-surface.tsx';
import { CardMenuContext } from '../components/card-menu.tsx';
import { useLocale } from '../components/modules/shared.tsx';
import { PredictionPage } from '../pages/prediction.tsx';
import { HeatPage } from '../pages/heat.tsx';

export function MarketSurface(props: MarketSurfaceProps) {
  const { preferences, sceneSelection, seat } = props;
  const { t, locale } = useLocale(props.localeSource);
  const page = props.predictionPage ? createElement(PredictionPage, { ...props, ...props.predictionPage })
    : props.heatPage ? createElement(HeatPage, { ...props, ...props.heatPage }) : createElement(Tabs, props);
  return createElement(CardMenuContext.Provider, { value: { preferences, sceneSelection, seat, t, locale } }, page);
}
