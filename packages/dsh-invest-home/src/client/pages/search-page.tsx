/**
 * `home-search` 页面的**回退版**:老核心没有 symbol search 公开面时,窄屏用这一页。
 *
 * 与首页自己的搜索浮层共用 {@link SearchPanel} —— 输入、防抖、键盘与五态只有一份;这里只补
 * 页面自己的 header(back + 标题)与内容留白。退栈、Esc 与返回手势归核心的
 * `PageStackView`,页面不再各写一套。
 *
 * 文案必须走首页自己的字典:页面栈给的 `t` 属于核心命名空间,拿它翻
 * `search.*` 会把 key 原样漏到界面上。它只用来翻 `pageStack.back`。
 *
 * @module dsh-invest-home/client/pages/search-page
 */

import { createElement, type ReactNode } from 'react';
import type { PageRenderProps } from 'dsh-invest/client/service';
import { PageHeader } from 'dsh-invest/client';
import { SearchPanel, useSearchProvider } from '../discover/search-panel.tsx';
import type { InvestHomeSearchHub } from '../discover/search.ts';
import { translateWith, type LocaleSource } from '../i18n.ts';

/** 页面组件需要的环境(入口在 apply 时闭包进来)。 */
export interface SearchPageDeps {
  /** 搜索来源注册表;来源可能迟到,页面自己订阅。 */
  readonly hub: InvestHomeSearchHub;
  /** 首页的语言面;页面文案不能借用核心命名空间的 `t`。 */
  readonly localeSource: LocaleSource;
}

/**
 * 造 `home-search` 页面组件。
 * @param deps - 搜索来源注册表与语言面。
 * @returns 页面组件(`pages.register({ kind: 'home-search', component })`)。
 */
export function createSearchPage(
  deps: SearchPageDeps,
): (props: PageRenderProps<Record<string, never>>) => ReactNode {
  return function HomeSearchPage({ back, t: coreT }: PageRenderProps<Record<string, never>>): ReactNode {
    const t = (key: string, params?: Record<string, string | number>): string =>
      translateWith(deps.localeSource, key, params);
    const provider = useSearchProvider(deps.hub);
    return createElement('div', {
      className: 'dsh-invest-home-search-page',
      'data-testid': 'home-search-page',
    },
      // 标题用首页字典,back 的无障碍文案(`pageStack.back`)留在核心字典里。
      createElement(PageHeader, { title: t('search.title'), back, t: coreT }),
      createElement('div', { className: 'dsh-invest-home-search-page-body' },
        createElement('div', { className: 'dsh-invest-home-search-page-inner' },
          createElement(SearchPanel, {
            open: true,
            onDone: back,
            t,
            ...(provider === undefined ? {} : { provider }),
          }))));
  };
}
