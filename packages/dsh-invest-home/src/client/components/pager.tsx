/**
 * 左右滑动切换标签的**手势层**。
 *
 * 为什么不用横向 `overflow-x: auto` 的翻页器:CSS 里 `overflow-x: auto` 会把
 * `overflow-y` 也算成 `auto`,于是翻页器变成第二个纵向滚动容器 —— 页面向下滚时
 * 滚到的是 tab 内部,而不是首页。这里改成 transform:横向手势由 pointer 事件接管,
 * 纵向留给根节点的原生滚动(`touch-action: pan-y`)。
 *
 * 只渲染**当前**标签(其余 `hidden`),所以位移只作用在可见的那一页;拖动时两端有
 * 阻尼,松手后超过阈值才切页 —— 与原生 tab 的手感一致。
 *
 * @module dsh-invest-home/client/components/pager
 */

import {
  createElement,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

/** 手势方向。 */
export type SwipeDirection = -1 | 0 | 1;

/** 超过这个位移就算一次滑动(px 下限/比例上限取小)。 */
const MIN_THRESHOLD = 28;
const MAX_THRESHOLD = 72;
/** 触发方向判定的比例:页宽的 18%。 */
const THRESHOLD_RATIO = 0.18;
/** 速度阈值(px/ms):甩一下也算,不必拖满比例。 */
const VELOCITY_THRESHOLD = 0.5;
/** 判定为横向手势前必须移动的距离,避免和纵向滚动抢。 */
const AXIS_LOCK_PX = 8;
/** 到端点后的阻尼。 */
const EDGE_RESISTANCE = 0.32;

/**
 * 松手后往哪边翻页。
 * @param dx - 总位移(右正左负)。
 * @param width - 页宽(量不到时按 0 处理)。
 * @param velocity - 松手瞬间的水平速度(px/ms)。
 * @returns `1` 下一页,`-1` 上一页,`0` 不翻。
 */
export function decideSwipe(dx: number, width: number, velocity: number): SwipeDirection {
  const threshold = Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, width * THRESHOLD_RATIO));
  if (dx <= -threshold || velocity <= -VELOCITY_THRESHOLD) return 1;
  if (dx >= threshold || velocity >= VELOCITY_THRESHOLD) return -1;
  return 0;
}

/** 一次按下到松手之间的记录。 */
interface Gesture {
  pointerId: number;
  x: number;
  y: number;
  axis: 'none' | 'x' | 'y';
  lastX: number;
  lastAt: number;
  velocity: number;
}

/** 翻页器 props。 */
export interface PagerProps {
  /** 当前索引。 */
  readonly index: number;
  /** 总页数。 */
  readonly count: number;
  /** 手势判定要翻页时调用。 */
  readonly onShift: (direction: -1 | 1) => void;
  readonly children?: ReactNode;
}

/**
 * 可滑动的一页。
 * @param props - 索引、页数与翻页回调。
 * @returns 包裹当前页的容器。
 */
export function Pager(props: PagerProps): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const [dragging, setDragging] = useState(false);

  /** 清掉拖动遗留的样式(不碰 index —— 翻页由上层决定)。 */
  const reset = (): void => {
    const node = ref.current;
    if (node !== null) {
      node.style.transform = '';
      node.style.transition = '';
    }
    if (gesture.current !== null) gesture.current = null;
    setDragging(false);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (gesture.current !== null) return;
    gesture.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      axis: 'none',
      lastX: event.clientX,
      lastAt: Date.now(),
      velocity: 0,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const current = gesture.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (current.axis === 'none') {
      if (Math.abs(dx) < AXIS_LOCK_PX && Math.abs(dy) < AXIS_LOCK_PX) return;
      current.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (current.axis === 'x') {
        setDragging(true);
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          /* 老内核/测试环境没有指针捕获:手势仍按坐标算 */
        }
      }
    }
    if (current.axis !== 'x') return;
    const now = Date.now();
    const elapsed = now - current.lastAt;
    if (elapsed > 0) current.velocity = (event.clientX - current.lastX) / elapsed;
    current.lastX = event.clientX;
    current.lastAt = now;
    const atStart = props.index <= 0 && dx > 0;
    const atEnd = props.index >= props.count - 1 && dx < 0;
    const shift = atStart || atEnd ? dx * EDGE_RESISTANCE : dx;
    const node = ref.current;
    if (node !== null) {
      node.style.transition = 'none';
      node.style.transform = `translate3d(${shift.toFixed(1)}px, 0, 0)`;
    }
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const current = gesture.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    const horizontal = current.axis === 'x';
    const dx = event.clientX - current.x;
    const velocity = current.velocity;
    reset();
    if (!horizontal) return;
    const width = ref.current?.getBoundingClientRect().width ?? 0;
    const direction = decideSwipe(dx, width, velocity);
    // 端点没有下一页:往端点外甩一下不该切到不存在的页(手感与原生分页一致)。
    const next = props.index + direction;
    if (direction !== 0 && next >= 0 && next <= props.count - 1) props.onShift(direction);
  };

  return createElement('div', {
    ref,
    className: 'dsh-invest-home-pager',
    'data-dragging': dragging ? 'true' : 'false',
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: reset,
    onPointerLeave: (event: ReactPointerEvent<HTMLDivElement>) => {
      // 指针离开元素且没有捕获时不能继续拖动;有捕获时浏览器不会再发 leave。
      if (gesture.current !== null && gesture.current.axis === 'x') {
        const captured = event.currentTarget.hasPointerCapture?.(event.pointerId) === true;
        if (!captured) reset();
      }
    },
  }, props.children);
}
