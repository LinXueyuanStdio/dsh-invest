/**
 * `asset:overview` 工作台窗口。
 *
 * 窗口与资产页是**同一个** `AssetSurface`,区别只有:
 *  · 窗口带 `win.visible`(最小化时停轮询);
 *  · 作用域来自 props(会话/工作区/全局),不是导航页的会话推导。
 *
 * @module dsh-invest-asset/client/window
 */

import { createElement, type ReactElement } from 'react';
import type { InvestPortfoliosApi, WindowComponentProps } from 'dsh-invest/client/service';
import { AssetSurface } from './components/asset-surface.tsx';
import type { LocaleSource } from './viewkit.ts';
import type { AssetSettingsStore } from './settings.ts';

/** 窗口组件需要的额外依赖。 */
export interface AssetWindowDeps {
  readonly localeSource: LocaleSource;
  readonly settings: AssetSettingsStore;
  /** 组合订阅面；缺席时窗口显示订阅不可用。 */
  readonly portfolios?: InvestPortfoliosApi;
  readonly onNotify?: (message: string) => void;
}

/**
 * 造窗口组件。
 * @param deps - 语言/偏好/通知。
 * @returns 组件。
 */
export function makeAssetWindow(
  deps: AssetWindowDeps,
): (props: WindowComponentProps) => ReactElement {
  return function AssetWindow(props: WindowComponentProps): ReactElement {
    return createElement(AssetSurface, {
      localeSource: deps.localeSource,
      settings: deps.settings,
      visible: props.win.visible,
      ...(deps.portfolios === undefined ? {} : { portfolios: deps.portfolios }),
      ...(deps.onNotify === undefined ? {} : { onNotify: deps.onNotify }),
    });
  };
}
