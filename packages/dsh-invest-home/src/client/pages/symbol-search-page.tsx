/**
 * `home-search` 页面(页面栈):窄屏下点首页头部的搜索输入框进这一页。
 *
 * 页面只画 header(返回 + 标题)与正文宿主;搜索本体是核心的通用
 * `SymbolSearchPanel` 的 `panel` 模式 —— 与宽屏弹窗、自选「添加标的」同一份。
 *
 * Esc / 返回手势 / 浏览器后退归核心的 `PageStackView`;面板模式不挂 document
 * 级 Esc。选中一个标的打开详情后退栈。
 *
 * @module dsh-invest-home/client/pages/symbol-search-page
 */

import { createElement, type ReactNode } from 'react';
import type { PageRenderProps } from 'dsh-invest/client/service';
import { PageHeader } from 'dsh-invest/client';
import { HomeSymbolSearch } from '../discover/symbol-search.tsx';

/** 页面组件需要的环境(入口在 apply 时闭包进来)。 */
export interface SymbolSearchPageDeps {
  /** 选中一行后打开标的详情。 */
  readonly openInstrument: (instrumentId: string, template?: string, name?: string) => boolean;
}

/**
 * 造 `home-search` 页面组件。
 * @param deps - 打开标的详情的动作。
 * @returns 页面组件(`pages.register({ kind: 'home-search', component })`)。
 */
export function createSymbolSearchPage(
  deps: SymbolSearchPageDeps,
): (props: PageRenderProps<Record<string, never>>) => ReactNode {
  return function HomeSymbolSearchPage({ back, t, locale }: PageRenderProps<Record<string, never>>): ReactNode {
    return createElement('div', {
      className: 'dsh-invest-home-symbol-search-page',
      'data-testid': 'home-search-page',
    },
      createElement(PageHeader, { title: t('pick.title'), back, t }),
      createElement('div', { className: 'dsh-invest-home-symbol-search-page-body' },
        createElement(HomeSymbolSearch, {
          mode: 'panel',
          t,
          ...(locale === undefined ? {} : { locale }),
          openInstrument: deps.openInstrument,
          onClose: back,
        })));
  };
}
