/**
 * `home-search` 页面(页面栈):窄屏下点首页头部的搜索输入框进这一页。
 *
 * 页面只提供 header(返回 + 标题)与挂载点;搜索本体是核心的 symbol search 面板
 * (`createGlobalSymbolSearch({ mode: 'panel' })`) —— 与宽屏弹窗、图表/自选的
 * symbol search 是同一份行模型、页签、键盘与虚拟滚动。
 *
 * Esc / 返回手势 / 浏览器后退归核心的 `PageStackView`:面板模式刻意不挂 document
 * 级 Esc;选中一行后才由 `onOpenChange(false)` 主动退栈。
 *
 * @module dsh-invest-home/client/pages/symbol-search-page
 */

import { createElement, useEffect, useRef, type ReactNode } from 'react';
import type { PageRenderProps } from 'dsh-invest/client/service';
import {
  PageHeader,
  createGlobalSymbolSearch,
  type GlobalSymbolSearchOptions,
  type SymbolSearchHandle,
} from 'dsh-invest/client';

/** 页面组件需要的环境(入口在 apply 时闭包进来)。 */
export interface SymbolSearchPageDeps {
  /** 选中一行后打开标的详情。 */
  readonly openInstrument: (instrumentId: string, template?: string, name?: string) => boolean;
  /** 造搜索句柄;缺省核心的 `createGlobalSymbolSearch`(测试可注入)。 */
  readonly create?: (options: GlobalSymbolSearchOptions) => SymbolSearchHandle;
}

/**
 * 造 `home-search` 页面组件。
 * @param deps - 打开动作与搜索工厂。
 * @returns 页面组件(`pages.register({ kind: 'home-search', component })`)。
 */
export function createSymbolSearchPage(
  deps: SymbolSearchPageDeps,
): (props: PageRenderProps<Record<string, never>>) => ReactNode {
  const create = deps.create ?? createGlobalSymbolSearch;
  return function HomeSymbolSearchPage({ back, t }: PageRenderProps<Record<string, never>>): ReactNode {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const leaving = useRef(false);
    /*
     * 页面栈的 `t` / `back` 在每次父级重渲染时都是新函数;放进 ref,effect 只跑一次,
     * 换语言或父级重画不会重建搜索(重建会丢掉查询与滚动位置)。
     */
    const live = useRef({ t, back });

    live.current = { t, back };
    useEffect(() => {
      const host = hostRef.current;
      if (host === null) return undefined;
      const handle = create({
        t: () => live.current.t,
        mode: 'panel',
        host,
        onSelect: (symbol) => { void deps.openInstrument(symbol); },
        onOpenChange: (open) => {
          // 选中一行后面板自己关闭;退栈由这里发起。页面被页面栈弹出时不能再退一次。
          if (!open && !leaving.current) live.current.back();
        },
      });
      handle.open();
      return () => {
        leaving.current = true;
        handle.destroy();
      };
    }, [create]);

    return createElement('div', {
      className: 'dsh-invest-home-symbol-search-page',
      'data-testid': 'home-search-page',
    },
      createElement(PageHeader, {
        title: t('symbolSearch.title'),
        back,
        t,
      }),
      createElement('div', { className: 'dsh-invest-home-symbol-search-page-body' },
        createElement('div', { ref: hostRef, className: 'dsh-invest-home-symbol-search-page-host' })));
  };
}
