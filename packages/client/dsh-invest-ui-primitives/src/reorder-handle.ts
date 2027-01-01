import { useEffect, useRef, type ButtonHTMLAttributes, type PointerEvent as ReactPointerEvent } from 'react';

type Reorder = (ids: readonly string[]) => void;

function scrollParent(grid: HTMLElement): HTMLElement | undefined {
  for (let node: HTMLElement | null = grid; node; node = node.parentElement) {
    if (/^(auto|scroll)$/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return undefined;
}

/** 只量当前网格的直接子项，嵌套榜单不能抢走外层卡片的落点。 */
function startDrag(
  event: ReactPointerEvent<HTMLButtonElement>,
  tile: HTMLElement,
  reorder: Reorder,
  onEnd: (suppressClick: boolean) => void,
) {
  const handle = event.currentTarget;
  const grid = tile.parentElement;
  if (!grid) return;
  const siblings = () => Array.from(grid.querySelectorAll<HTMLElement>(':scope > [data-sort-ids]'));
  const root = scrollParent(grid);
  const ordered = () => siblings().sort((a, b) => Number(a.style.order) - Number(b.style.order));
  const { pointerId, clientX, clientY } = event;
  handle.setPointerCapture?.(pointerId);
  let active = false;
  let moved = false;
  let target: HTMLElement | undefined;
  let frame = 0;
  let x = clientX;
  let y = clientY;

  function activate() {
    if (active) return;
    active = true;
    tile.dataset.dragging = 'true';
  }
  const timer = setTimeout(activate, 120);

  function hitTest() {
    return siblings().find(node => {
      const rect = node.getBoundingClientRect();
      return node !== tile && rect.width > 0 && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    });
  }

  function update() {
    const next = hitTest();
    if (next === target) return;
    if (target) delete target.dataset.drop;
    target = next;
    if (target) {
      const tiles = ordered();
      const after = tiles.indexOf(target) > tiles.indexOf(tile);
      const sameRow = Math.abs(target.getBoundingClientRect().top - tile.getBoundingClientRect().top) < 1;
      target.dataset.drop = sameRow ? (after ? 'right' : 'left') : (after ? 'bottom' : 'top');
    }
  }

  function scroll() {
    if (!root) return;
    const { top, bottom } = root.getBoundingClientRect();
    const inset = Math.min(root.clientHeight / 4, 72);
    const delta = y < top + inset ? -10 : y > bottom - Math.min(inset, 40) ? 10 : 0;
    const before = root.scrollTop;
    root.scrollTop += delta;
    if (before === root.scrollTop) return;
    update();
    frame = requestAnimationFrame(scroll);
  }

  function move(e: PointerEvent) {
    if (e.pointerId !== pointerId) return;
    x = e.clientX;
    y = e.clientY;
    // 静止按住只给出抓取反馈，松手仍按点击处理，避免慢一点的轻触被吞掉。
    if (!moved && Math.hypot(x - clientX, y - clientY) < 5) return;
    moved = true;
    activate();
    update();
    if (root) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(scroll);
    }
  }

  function finish(e: PointerEvent) {
    if (e.pointerId !== pointerId) return;
    cleanup(e.type !== 'pointerup' || moved);
    if (!moved || e.type !== 'pointerup') return;
    x = e.clientX;
    y = e.clientY;
    const drop = hitTest();
    if (!drop) return;
    const tiles = ordered().filter(node => node.getBoundingClientRect().width > 0);
    const from = tiles.indexOf(tile);
    const to = tiles.indexOf(drop);
    if (from < 0 || to < 0) return;
    tiles.splice(from, 1);
    tiles.splice(to, 0, tile);
    reorder(tiles.flatMap(node => node.dataset.sortIds!.split(' ')));
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    cancel();
  }

  function cancel() {
    cleanup(true);
  }

  function cleanup(suppressClick: boolean) {
    onEnd(suppressClick);
    clearTimeout(timer);
    if (frame) cancelAnimationFrame(frame);
    delete tile.dataset.dragging;
    if (target) delete target.dataset.drop;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    handle.removeEventListener('lostpointercapture', finish);
    window.removeEventListener('blur', cancel);
    window.removeEventListener('keydown', onKeyDown, true);
  }
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  handle.addEventListener('lostpointercapture', finish);
  window.addEventListener('blur', cancel);
  window.addEventListener('keydown', onKeyDown, true);
  return cancel;
}

/**
 * 把手所在的直接子项用 data-sort-ids 标记，组合卡用空格分隔成员。
 * 排序按 CSS order，未指定时按 DOM 顺序。只在有效落点松手时提交可见项。
 */
export function useReorderHandle(reorder: Reorder | undefined, activate?: () => void): ButtonHTMLAttributes<HTMLButtonElement> {
  const cancel = useRef<(() => void) | undefined>(undefined);
  const suppressNextClick = useRef(false);
  useEffect(() => () => cancel.current?.(), []);
  return {
    onPointerDown(event) {
      if (!reorder || event.button !== 0 || event.isPrimary === false) return;
      const tile = event.currentTarget.closest<HTMLElement>('[data-sort-ids]');
      if (!tile) return;
      event.stopPropagation();
      cancel.current?.();
      suppressNextClick.current = false;
      cancel.current = startDrag(event, tile, reorder, suppress => {
        suppressNextClick.current = suppress;
        cancel.current = undefined;
      });
    },
    onClick(event) {
      if (!suppressNextClick.current || event.detail === 0) activate?.();
    },
  };
}
