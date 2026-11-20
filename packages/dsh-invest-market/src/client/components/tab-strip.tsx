/**
 * 行情页的 tab 条。
 *
 * 与首页同源（`dsh-invest-home/src/client/components/tab-strip.tsx`），复制时只换了
 * 数据形状（十项固定分类）与命名空间。原生的 `role="tablist"`：左右方向键、Home/End
 * 都按 WAI-ARIA 的 tabs 模式走（选择跟着焦点移动，只保留一个 tab 在 Tab 顺序里）。
 * 横向溢出时整条可以滑，不把十个标签压成两行。
 *
 * @module dsh-invest-market/client/components/tab-strip
 */

import {
  createElement,
  useCallback,
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
} from 'react';
import type { MarketCategory, MarketCategoryId } from '../types.ts';

/** tab 条的入参。 */
export interface MarketTabStripProps {
  readonly categories: readonly MarketCategory[];
  readonly activeId: MarketCategoryId;
  readonly onSelect: (id: MarketCategoryId) => void;
  /** 无障碍名字（字典里的「行情分类」）。 */
  readonly label: string;
  /** 一个分类的显示名（由壳从语言面求值）。 */
  readonly titleOf: (category: MarketCategory) => string;
  /** 第 index 个标签的 DOM id（与面板的 aria-labelledby 对应）。 */
  readonly idOf: (index: number) => string;
  /** 第 index 个面板的 DOM id（标签的 aria-controls）。 */
  readonly panelIdOf: (index: number) => string;
}

/**
 * 把当前标签滚进可视区（只做最近距离，不把整页滚走）。
 * @param node - 标签按钮。
 */
function reveal(node: HTMLElement | undefined): void {
  if (node === undefined) return;
  try {
    node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } catch {
    /* 老内核/测试环境没有它 */
  }
}

/**
 * 分类 tab 条。
 * @param props - 分类、当前项与回调。
 * @returns tablist 节点。
 */
export function MarketTabStrip(props: MarketTabStripProps): ReactElement {
  const buttons = useRef(new Map<MarketCategoryId, HTMLButtonElement>());
  const { categories, activeId, onSelect } = props;

  useEffect(() => {
    reveal(buttons.current.get(activeId));
  }, [activeId]);

  const onKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (categories.length === 0) return;
    const at = categories.findIndex((category) => category.id === activeId);
    const from = at < 0 ? 0 : at;
    let next = from;
    if (event.key === 'ArrowRight') next = (from + 1) % categories.length;
    else if (event.key === 'ArrowLeft') next = (from - 1 + categories.length) % categories.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = categories.length - 1;
    else return;
    event.preventDefault();
    const target = categories[next];
    if (target === undefined) return;
    onSelect(target.id);
    /*
     * 选择是 React 状态更新；立刻 focus 会落在下一帧才变成新 tabindex 的按钮上，
     * 而焦点必须在选择之后才移动，否则读屏念的还是旧项。
     */
    setTimeout(() => {
      reveal(buttons.current.get(target.id));
      buttons.current.get(target.id)?.focus();
    }, 0);
  }, [activeId, categories, onSelect]);

  return createElement('div', {
    className: 'dsh-invest-market-stick',
    role: 'tablist',
    'aria-label': props.label,
    'aria-orientation': 'horizontal',
    onKeyDown,
  }, categories.map((category, index) => createElement('button', {
    key: category.id,
    ref: (node: HTMLButtonElement | null): void => {
      if (node === null) buttons.current.delete(category.id);
      else buttons.current.set(category.id, node);
    },
    id: props.idOf(index),
    type: 'button',
    role: 'tab',
    className: 'dsh-invest-market-tab',
    'data-category': category.id,
    'aria-selected': category.id === activeId,
    'aria-controls': props.panelIdOf(index),
    tabIndex: category.id === activeId ? 0 : -1,
    onClick: () => onSelect(category.id),
  }, props.titleOf(category))));
}
