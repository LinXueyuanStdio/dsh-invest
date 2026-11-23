/**
 * 固定/可测量的行窗口。
 *
 * 这是 `references/dsh-context` 的 `useSurfaceWindow` 的缩小版：只保留
 * scroll + overscan + 方向键 + roving tabindex，不依赖它的缓存和锚点机制。
 * 行的真实高度由 `data-vrow-key` 节点在每帧测量，展开行也能把后续行推下去。
 *
 * @module dsh-invest-executor-context/client/use-row-window
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';

export interface RowWindow {
  readonly from: number;
  readonly to: number;
  readonly topPad: number;
  readonly bottomPad: number;
  readonly enabled: boolean;
  readonly activeKey: string | null;
  onKeyDown(event: ReactKeyboardEvent<HTMLElement>): void;
  tabIndexFor(key: string): number;
  setActiveKey(key: string | null): void;
  scrollToIndex(index: number): void;
}

const DEFAULT_ESTIMATE = 34;
const DEFAULT_OVERSCAN = 8;
const DEFAULT_MIN_COUNT = 30;

function lowerBound(offsets: Float64Array, value: number): number {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (offsets[mid]! < value) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * 按滚动位置只渲染窗口内的行。
 * @param ref - 滚动容器。
 * @param count - 总行数。
 * @param getKey - 行键。
 * @param estimate - 未测量前的行高。
 * @param overscan - 上下额外行数。
 * @param minCount - 小于该数时不做窗口。
 * @returns 窗口状态与键盘处理。
 */
export function useRowWindow(
  ref: RefObject<HTMLElement | null>,
  count: number,
  getKey: (index: number) => string,
  estimate = DEFAULT_ESTIMATE,
  overscan = DEFAULT_OVERSCAN,
  minCount = DEFAULT_MIN_COUNT,
): RowWindow {
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(0);
  const [version, setVersion] = useState(0);
  const [activeKey, setActiveKeyState] = useState<string | null>(null);
  const heights = useRef(new Map<string, number>());
  const keys = useMemo(() => Array.from({ length: count }, (_, index) => getKey(index)), [count, getKey]);
  const indexOf = useMemo(() => new Map(keys.map((key, index) => [key, index])), [keys]);
  const offsets = useMemo(() => {
    const out = new Float64Array(count + 1);
    for (let index = 0; index < count; index++) {
      const measured = heights.current.get(keys[index]!);
      out[index + 1] = out[index]! + (measured !== undefined && measured > 0 ? measured : estimate);
    }
    return out;
  }, [count, estimate, keys, version]);
  const enabled = count > minCount;

  useEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const read = (): void => {
      setScrollTop(el.scrollTop);
      setViewport(el.clientHeight);
    };
    read();
    el.addEventListener('scroll', read, { passive: true });
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(read);
      observer.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', read);
      observer?.disconnect();
    };
  }, [ref]);

  useLayoutEffect(() => {
    const root = ref.current;
    if (root === null) return;
    let changed = false;
    for (const node of root.querySelectorAll<HTMLElement>('[data-vrow-key]')) {
      const key = node.dataset['vrowKey'];
      if (key === undefined) continue;
      const height = node.offsetHeight;
      if (height > 0 && heights.current.get(key) !== height) {
        heights.current.set(key, height);
        changed = true;
      }
    }
    if (changed) setVersion((value) => value + 1);
  });

  const from = enabled ? Math.min(Math.max(0, count - 1), Math.max(0, lowerBound(offsets, scrollTop) - overscan)) : 0;
  const visibleEnd = scrollTop + Math.max(viewport, estimate * (overscan + 1));
  const to = enabled ? Math.min(count - 1, lowerBound(offsets, visibleEnd) + overscan) : Math.max(0, count - 1);
  const topPad = enabled ? offsets[from]! : 0;
  const bottomPad = enabled ? Math.max(0, offsets[count]! - offsets[Math.min(to + 1, count)]!) : 0;

  const scrollToIndex = useCallback((index: number): void => {
    const el = ref.current;
    if (el === null) return;
    const top = offsets[Math.max(0, Math.min(count, index))]!;
    const bottom = offsets[Math.max(0, Math.min(count, index + 1))]!;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight;
  }, [count, offsets, ref]);

  const focusKey = useCallback((key: string): void => {
    const focus = (): void => {
      const root = ref.current;
      if (root === null) return;
      const escaped = typeof CSS === 'undefined' || typeof CSS.escape !== 'function' ? key.replace(/"/g, '\\"') : CSS.escape(key);
      const row = root.querySelector<HTMLElement>(`[data-vrow-key="${escaped}"]`);
      const target = row?.matches('button, [href], input, [tabindex]')
        ? row
        : row?.querySelector<HTMLElement>('button, [href], input, [tabindex]');
      target?.focus();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focus);
    else setTimeout(focus, 0);
  }, [ref]);

  const onKeyDown = useCallback((event: ReactKeyboardEvent<HTMLElement>): void => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))) return;
    const row = target instanceof Element ? target.closest<HTMLElement>('[data-vrow-key]') : null;
    const known = row?.dataset['vrowKey'];
    const current = known !== undefined ? indexOf.get(known) : undefined;
    const start = current ?? (to >= from ? from : 0);
    const page = Math.max(1, Math.floor((viewport || estimate * 10) / estimate));
    let next = start;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = start + 1;
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = start - 1;
    else if (event.key === 'PageDown') next = start + page;
    else if (event.key === 'PageUp') next = start - page;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    else return;
    event.preventDefault();
    const nextIndex = Math.max(0, Math.min(count - 1, next));
    const nextKey = keys[nextIndex]!;
    setActiveKeyState(nextKey);
    scrollToIndex(nextIndex);
    focusKey(nextKey);
  }, [count, enabled, estimate, focusKey, from, indexOf, keys, scrollToIndex, to, viewport]);

  const tabIndexFor = useCallback((key: string): number => {
    if (activeKey !== null) return activeKey === key ? 0 : -1;
    return key === keys[enabled ? from : 0] ? 0 : -1;
  }, [activeKey, enabled, from, keys]);

  return {
    from,
    to,
    topPad,
    bottomPad,
    enabled,
    activeKey,
    onKeyDown,
    tabIndexFor,
    setActiveKey: setActiveKeyState,
    scrollToIndex,
  };
}
