import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { layout, type Rect } from '../heat-layout.ts';
import { toneOf } from '../format.ts';

export function position({ x, y, w, h }: Rect): CSSProperties {
  return { left: x + '%', top: y + '%', width: w + '%', height: h + '%' };
}

/** One observer per map. The sidebar and the full page can resize independently of the viewport. */
export function HeatCanvas(props: {
  label: string;
  full?: boolean;
  className?: string;
  height?: (width: number) => number;
  children: (width: number, height: number) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = useState({ width: 640, height: 360 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = el;
      if (width && height) setSize(prev => prev.width === width && prev.height === height ? prev : { width, height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} role="group" aria-label={props.label}
    className={`dsh-invest-market-tree ${props.className ?? ''}`} data-full={!!props.full}
    style={{ height: props.height?.(width) }}>
    {props.children(width, height)}
  </div>;
}

function paint(value: number | undefined, peak: number, unsigned = false) {
  const tone = unsigned && value ? 'accent' : toneOf(value);
  const ratio = Math.min(1, Math.abs(value ?? 0) / peak);
  return {
    className: `is-${tone}`,
    style: { '--heat-strength': (10 + 51 * ratio ** 0.8) + '%' } as CSSProperties,
  };
}

export function HeatLegend({ peak = 3 }: { peak?: number }) {
  return <div className="dsh-invest-market-heat-legend">
    {[-3, -2, -1, 0, 1, 2, 3].map(i => {
      const pct = i * peak / 3;
      return <span key={i} {...paint(pct, peak)}>{pct > 0 ? '+' : ''}{pct}%</span>;
    })}
  </div>;
}

interface Cell {
  name: string;
  value: string;
  change?: number;
  detail?: string;
  title?: string;
  peak?: number;
  unsigned?: boolean;
  onClick?: () => void;
  board?: string;
  pressed?: boolean;
}

export function HeatCell({ rect, ...cell }: Cell & { rect?: Rect }) {
  const { className, style } = paint(cell.change, cell.peak ?? 3, cell.unsigned);
  const label = cell.title ?? [cell.name, cell.value, cell.detail].filter(Boolean).join(' · ');
  return <button type="button" disabled={!cell.onClick} onClick={cell.onClick}
    data-board={cell.board} aria-pressed={cell.pressed} aria-label={label} title={label}
    className={`dsh-invest-market-heat-cell ${className}${cell.onClick ? ' is-clickable' : ''}`}
    style={rect ? { ...style, ...position(rect) } : style}>
    <span>{cell.name}</span>
    <strong>{cell.value}</strong>
    {cell.detail && <small>{cell.detail}</small>}
  </button>;
}

/** Net amounts can cancel out or be absent. Reserve a base area so every filter remains usable. */
export function FlowHeat(props: {
  cells: (Cell & { id: string; net?: number })[];
  label: string;
  preview?: boolean;
  className?: string;
}) {
  const weights = props.cells.map(cell => Math.sqrt(Math.abs(cell.net ?? 0)));
  const base = weights.reduce((a, b) => a + b, 0) / weights.length || 1;
  const tiles = props.cells.map((cell, i) => ({ cell, amount: base + weights[i]! }));
  // Target pixels per cell. The full view leaves room for the third line.
  const area = props.preview ? 4_000 : 10_500;
  return <HeatCanvas label={props.label} className={props.className}
    height={width => Math.max(200, Math.min(props.preview ? 420 : 1200, Math.ceil(tiles.length * area / width)))}>
    {(width, height) => layout(tiles, width / height).map(rect =>
      <HeatCell key={rect.tile.cell.id} {...rect.tile.cell} rect={rect} />)}
  </HeatCanvas>;
}
