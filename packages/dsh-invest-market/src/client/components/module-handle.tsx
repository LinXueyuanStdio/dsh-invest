import { createContext, useContext, useEffect, useRef, type ButtonHTMLAttributes, type PointerEvent as ReactPointerEvent } from 'react';
import { GripVertical } from 'lucide-react';
import type { ModulePrefsView } from '../module-prefs.ts';
import { translateWith, type LocaleSource } from '../i18n.ts';

export const ModuleHandleContext = createContext<{
  localeSource: LocaleSource;
  reorder: ModulePrefsView['reorder'];
  customize: () => void;
} | null>(null);

/** 只量当前网格的直接子项，嵌套榜单不能抢走外层卡片的落点。 */
function startDrag(event: ReactPointerEvent<HTMLButtonElement>, reorder: ModulePrefsView['reorder'], onDrag: () => void) {
  const handle = event.currentTarget;
  const tile = handle.closest<HTMLElement>('[data-sort-ids]')!;
  const grid = tile.parentElement!;
  const siblings = () => Array.from(grid.querySelectorAll<HTMLElement>(':scope > [data-sort-ids]'));
  const root = tile.closest<HTMLElement>('.dsh-invest-market-settings-body, .dsh-invest-market-root');
  const { pointerId, clientX, clientY } = event;
  handle.setPointerCapture?.(pointerId);
  let active = false;
  let target: HTMLElement | undefined;
  let frame = 0;
  let x = clientX;
  let y = clientY;

  function activate() {
    if (active) return;
    active = true;
    onDrag();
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
      const after = Number(target.style.order) > Number(tile.style.order);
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
    if (!active && Math.hypot(x - clientX, y - clientY) < 5) return;
    activate();
    update();
    if (root) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(scroll);
    }
  }

  function finish(e: PointerEvent) {
    if (e.pointerId !== pointerId) return;
    cleanup();
    if (!active || e.type !== 'pointerup') return;
    x = e.clientX;
    y = e.clientY;
    const drop = hitTest();
    if (!drop) return;
    const tiles = siblings().filter(node => node.getBoundingClientRect().width > 0)
      .sort((a, b) => Number(a.style.order) - Number(b.style.order));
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
    cleanup();
  }

  function cleanup() {
    clearTimeout(timer);
    if (frame) cancelAnimationFrame(frame);
    delete tile.dataset.dragging;
    if (target) delete target.dataset.drop;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    handle.removeEventListener('lostpointercapture', finish);
    window.removeEventListener('blur', cleanup);
    window.removeEventListener('keydown', onKeyDown, true);
  }
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  handle.addEventListener('lostpointercapture', finish);
  window.addEventListener('blur', cleanup);
  window.addEventListener('keydown', onKeyDown, true);
  return cleanup;
}

export function useReorderHandle(reorder: ModulePrefsView['reorder'], activate: () => void): ButtonHTMLAttributes<HTMLButtonElement> {
  const cancel = useRef<(() => void) | undefined>(undefined);
  const dragged = useRef(false);
  useEffect(() => () => cancel.current?.(), []);
  return {
    onPointerDown(event) {
      if (event.button !== 0 || event.isPrimary === false) return;
      event.stopPropagation();
      cancel.current?.();
      dragged.current = false;
      cancel.current = startDrag(event, reorder, () => { dragged.current = true; });
    },
    onClick(event) {
      if (!dragged.current || event.detail === 0) activate();
    },
  };
}

export function ModuleHandle({ title }: { title: string }) {
  const context = useContext(ModuleHandleContext);
  if (!context) return null;
  return <CardHandle label={translateWith(context.localeSource, 'layout.drag', { title })}
    reorder={context.reorder} customize={context.customize} />;
}

function CardHandle({ label, reorder, customize }: {
  label: string; reorder: ModulePrefsView['reorder']; customize: () => void;
}) {
  const handle = useReorderHandle(reorder, customize);
  return (
    <button type="button" className="dsh-invest-market-module-handle" aria-label={label} title={label} {...handle}>
      <GripVertical size={14} strokeWidth={2} aria-hidden="true" />
    </button>
  );
}
