/**
 * 左右翻页的 viewpager。
 *
 * 手势、拖拽、循环与 page 状态由 Ark UI 的 Carousel 负责；这里只把数组数据映射成
 * slide，并补上键盘左右键与可读的上一页/下一页标签。与旧的首页 pager 不同，它不
 * 自己接管 pointer 事件：Ark 已处理横滑与纵向滚动分离，并且在窄屏上拖动时仍让
 * 页面纵向滚动（track 上 `touch-action: pan-y`）。
 *
 * 鼠标拖动不翻页（`allowMouseDrag` 不开）：页面里的文字要能用鼠标拖选；桌面翻页
 * 走圆点/箭头与键盘。触摸不受影响。
 *
 * 不按宽度切换结构：控制条在窄容器里只改触控尺寸，slide 始终是同一份 DOM。
 *
 * @module dsh-invest-ui-primitives/view-pager
 */

import { useCallback, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { Carousel } from '@ark-ui/react/carousel';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { clsx } from 'clsx';
import { useUiPrimitivesStyles } from './use-styles.ts';

/** 一页。 */
export interface ViewPagerPage {
  /** 稳定的 React key；不要用 index。 */
  readonly key: string;
  readonly content: ReactNode;
}

/** viewpager 的入参。 */
export interface ViewPagerProps {
  readonly pages: readonly ViewPagerPage[];
  /** 当前页（0 起）。 */
  readonly index: number;
  readonly onIndexChange: (index: number) => void;
  /** 无障碍名字，例如「行情详情」。 */
  readonly label: string;
  /** 上一页按钮的可读标签。 */
  readonly previousLabel: string;
  /** 下一页按钮的可读标签。 */
  readonly nextLabel: string;
  /** 第 index 个圆点的可读标签（index 从 0 起）。 */
  readonly pageLabel: (index: number) => string;
  /** 是否画左右箭头与圆点；只有一页时自动不画。 */
  readonly showControls?: boolean;
  readonly loop?: boolean;
  readonly className?: string;
}

/** 循环或夹到端点。 */
function pageOf(index: number, count: number, loop: boolean): number {
  if (count <= 0) return 0;
  if (loop) return (index + count) % count;
  return Math.max(0, Math.min(count - 1, index));
}

/**
 * viewpager。
 * @param props - 见 {@link ViewPagerProps}。
 * @returns 翻页器。
 */
export function ViewPager({
  pages,
  index,
  onIndexChange,
  label,
  previousLabel,
  nextLabel,
  pageLabel,
  showControls = true,
  loop = false,
  className,
}: ViewPagerProps): ReactElement {
  useUiPrimitivesStyles();
  const count = pages.length;
  const current = pageOf(index, count, false);

  const onKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement | null;
    if (target !== null && target.closest('input, textarea, select, [contenteditable="true"]') !== null) return;
    let next: number | undefined;
    if (event.key === 'ArrowLeft') next = pageOf(current - 1, count, loop);
    else if (event.key === 'ArrowRight') next = pageOf(current + 1, count, loop);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = Math.max(0, count - 1);
    if (next === undefined || next === current) return;
    event.preventDefault();
    onIndexChange(next);
  }, [count, current, loop, onIndexChange]);

  return (
    <Carousel.Root
      className={clsx('dsh-invest-ui-pager', className)}
      page={current}
      slideCount={count}
      onPageChange={(details) => { onIndexChange(details.page); }}
      loop={loop}
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      <div className="dsh-invest-ui-pager-viewport">
        <Carousel.ItemGroup className="dsh-invest-ui-pager-track">
          {pages.map((page, at) => (
            <Carousel.Item key={page.key} index={at} className="dsh-invest-ui-pager-slide">
              {page.content}
            </Carousel.Item>
          ))}
        </Carousel.ItemGroup>
      </div>
      {showControls && count > 1 ? (
        <div className="dsh-invest-ui-pager-controls">
          <Carousel.PrevTrigger className="dsh-invest-ui-pager-arrow" aria-label={previousLabel} title={previousLabel}>
            <ChevronLeft size={14} aria-hidden="true" />
          </Carousel.PrevTrigger>
          <Carousel.IndicatorGroup className="dsh-invest-ui-pager-dots" aria-label={label}>
            {pages.map((page, at) => (
              <Carousel.Indicator
                key={page.key}
                index={at}
                className="dsh-invest-ui-pager-dot"
                aria-label={pageLabel(at)}
                title={pageLabel(at)}
              />
            ))}
          </Carousel.IndicatorGroup>
          <Carousel.NextTrigger className="dsh-invest-ui-pager-arrow" aria-label={nextLabel} title={nextLabel}>
            <ChevronRight size={14} aria-hidden="true" />
          </Carousel.NextTrigger>
        </div>
      ) : null}
    </Carousel.Root>
  );
}
