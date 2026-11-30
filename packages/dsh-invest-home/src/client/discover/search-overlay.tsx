/**
 * 首页自己的标的搜索浮层 —— **老核心的回退路径**。
 *
 * 当前核心有 `createGlobalSymbolSearch` 时,宽屏开的是同一个 symbol search 弹窗;
 * 只有那条公开面缺席时,首页才退回这份自带结果面的浮层。
 *
 * ## 为什么是模态浮层
 *
 * 旧的「原地替换导航行」把搜索框塞进 sticky 头部,并把词作为 `search` prop 传给
 * 当前 tab —— 那只能过滤**已经加载**的内容。真实搜索要跨全部来源,所以它需要
 * 自己的结果面:模态层(宿主的 `Modal`,portal 到 `document.body`)负责焦点归还、
 * 遮罩与 Esc 层序;首页根节点的 `container-type` 会成为 `position: fixed` 后代的
 * 包含块,原地画覆盖层只会盖住右侧栏。
 *
 * ## 搜索本体不在这里
 *
 * 输入、防抖、键盘与五态在 {@link SearchPanel};回退的窄屏页在
 * (`pages/search-page.tsx`),这里只负责套一层 Modal。
 *
 * @module dsh-invest-home/client/discover/search-overlay
 */

import { createElement, type ReactElement } from 'react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { fallbackTranslate, type Translate } from '../i18n.ts';
import { SearchPanel } from './search-panel.tsx';
import type { InvestHomeSearchProvider } from './search.ts';

export { SEARCH_DEBOUNCE_MS } from './search-panel.tsx';

/** 浮层 props。 */
export interface SearchOverlayProps {
  readonly open: boolean;
  onClose(): void;
  /** 生效的来源;缺席时画 unavailable 而不是转圈。 */
  readonly provider?: InvestHomeSearchProvider;
  /** 文案;缺席时用本地默认字典(英文)。 */
  readonly t?: Translate;
}

/**
 * 搜索浮层。
 * @param props - 开关、来源与文案。
 * @returns 宿主 `Modal` 里的 {@link SearchPanel}。
 */
export function SearchOverlay(props: SearchOverlayProps): ReactElement | null {
  const t = props.t ?? fallbackTranslate;
  return createElement(Modal, {
    open: props.open,
    title: t('search.title'),
    closeLabel: t('search.close'),
    onClose: props.onClose,
    className: 'dsh-invest-home-search-overlay',
  }, createElement(SearchPanel, {
    open: props.open,
    onDone: props.onClose,
    closeOnTab: true,
    t,
    ...(props.provider === undefined ? {} : { provider: props.provider }),
  }));
}
