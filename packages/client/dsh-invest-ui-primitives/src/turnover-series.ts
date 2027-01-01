import { useState, type KeyboardEvent, type PointerEvent } from 'react';

export interface TurnoverPoint {
  readonly date: string;
  readonly amount: number;
}

/** 首页和行情图都按日期固定读数，避免新增交易日时选中位置漂移。 */
export function useTurnoverSeries(points: readonly TurnoverPoint[], limit: number) {
  const [days, setDays] = useState(limit);
  const [pinned, setPinned] = useState<string>();
  const [hover, preview] = useState<string>();
  const latest = points.at(-1);
  if (!latest) return undefined;

  const visible = points.slice(-days);
  const selected = visible.find(p => p.date === pinned);
  const current = visible.find(p => p.date === hover) ?? selected ?? latest;
  const position = visible.indexOf(current);
  // 左端仍使用窗口外的历史，均额排除所选日（可能尚未收盘）。
  const index = points.length - visible.length + position;
  const previous = points[index - 1];
  const average = index >= 5 ? points.slice(index - 5, index).reduce((sum, p) => sum + p.amount, 0) / 5 : null;
  const delta = previous ? current.amount - previous.amount : null;
  const pct = previous && previous.amount > 0 && delta != null ? delta / previous.amount * 100 : null;
  const clamp = (i: number) => Math.max(0, Math.min(visible.length - 1, i));
  function inspect(event: PointerEvent<Element>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return undefined;
    return visible[clamp(Math.floor((event.clientX - rect.left) * visible.length / rect.width))]?.date;
  }
  function commit(day?: string) {
    preview(undefined);
    setPinned(day === latest?.date ? undefined : day);
  }

  const slider = {
    role: 'slider' as const,
    tabIndex: 0,
    'aria-valuemin': 1,
    'aria-valuemax': visible.length,
    'aria-valuenow': position + 1,
    onPointerDown(event: PointerEvent<Element>) {
      if (event.button !== 0 || !event.isPrimary) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      preview(inspect(event));
    },
    onPointerMove(event: PointerEvent<Element>) {
      if (event.currentTarget.hasPointerCapture(event.pointerId) || (event.pointerType === 'mouse' && !selected)) {
        preview(inspect(event));
      }
    },
    onPointerUp(event: PointerEvent<Element>) {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) commit(inspect(event));
    },
    onPointerLeave: () => preview(undefined),
    onPointerCancel: () => preview(undefined),
    onKeyDown(event: KeyboardEvent<Element>) {
      const next = { ArrowLeft: position - 1, ArrowDown: position - 1, ArrowRight: position + 1,
        ArrowUp: position + 1, Home: 0, End: visible.length - 1 }[event.key];
      if (next == null && (event.key !== 'Escape' || (!selected && !hover))) return;
      event.stopPropagation();
      event.preventDefault();
      commit(next == null ? undefined : visible[clamp(next)]?.date);
    },
  };
  const reset = {
    disabled: !selected,
    // 快速横拖后浏览器可能吞掉紧接着的触屏 click。
    onPointerUp(e: PointerEvent<HTMLButtonElement>) {
      const button = e.currentTarget;
      if (e.pointerType === 'touch' && button === button.ownerDocument.elementFromPoint(e.clientX, e.clientY)) commit();
    },
    onClick: () => commit(),
  };
  const ranges = [5, 20, limit].filter((_, i, all) => (all[i - 1] ?? 0) < points.length)
    .map(n => ({
      days: n, count: Math.min(n, points.length),
      active: visible.length === Math.min(n, points.length),
      choose() { setDays(n); commit(); },
    }));
  return { visible, current, latest, previous, average, delta, pct, ranges, slider, reset };
}
