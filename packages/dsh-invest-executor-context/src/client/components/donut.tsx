/**
 * 轻量饼图：环形分段 + 中心读数 + 图例联动。
 *
 * 跟 `references/dsh-context` 的 `donut.tsx` / `sliceList.tsx` 同一套做法：
 * 分段之间留细缝，hover 一段会压暗其它段并高亮对应图例行；不引图表依赖。
 * @module dsh-invest-executor-context/client/components/donut
 */
import { useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';

/** 稳定的分类色；深浅色主题下都保持可读。 */
export const SLICE_COLORS = ['#2f8f7a', '#c98a3b', '#5b82c9', '#a06cbf', '#c25b5b', '#3fa3a3', '#8d9a44'] as const;

/** 一个环段。 */
export interface DonutSegment {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly color: string;
}

/** 图例一行。 */
export interface SliceRow {
  readonly key: string;
  readonly label: string;
  readonly color: string;
  /** 0–100 的百分比。 */
  readonly pct: number;
  /** 主读数，如 `5 次`。 */
  readonly value: string;
  /** 次读数，如 `平均 847 ms`。 */
  readonly sub?: string;
  readonly dim?: boolean;
}

const GAP = 0.55;

/**
 * 环图。
 * @param props - 分段、中心文字、尺寸与 hover 联动。
 * @returns 带中心读数的 SVG。
 */
export function Donut({
  segments,
  centerTop,
  centerSub,
  size = 92,
  hoverKey,
  onHoverKey,
  label,
}: {
  readonly segments: readonly DonutSegment[];
  readonly centerTop: string;
  readonly centerSub: string;
  readonly size?: number;
  readonly hoverKey?: string | null;
  readonly onHoverKey?: (key: string | null) => void;
  readonly label: string;
}): ReactElement {
  const total = segments.reduce((sum, segment) => sum + (segment.value > 0 ? segment.value : 0), 0);
  const arcs: { key: string; color: string; len: number; offset: number }[] = [];
  let acc = 0;
  if (total > 0) {
    for (const segment of segments) {
      const value = segment.value > 0 ? segment.value : 0;
      if (value === 0) continue;
      const pct = value / total * 100;
      arcs.push({ key: segment.key, color: segment.color, len: pct, offset: 100 - acc + 25 });
      acc += pct;
    }
  }
  if (arcs.length > 1) {
    for (const arc of arcs) {
      const cut = Math.min(GAP / 2, arc.len / 4);
      arc.len -= cut * 2;
      arc.offset -= cut;
    }
  }
  const dim = hoverKey !== null && hoverKey !== undefined && arcs.some((arc) => arc.key === hoverKey);
  return (
    <div
      className="dsh-invest-executor-context-act-donut"
      style={{ width: size, height: size }}
      data-donut={label}
      onMouseLeave={() => onHoverKey?.(null)}
    >
      <svg viewBox="0 0 42 42" width={size} height={size} role="img" aria-label={label}>
        {arcs.length === 0 ? (
          <circle className="dsh-invest-executor-context-act-donut-track" cx="21" cy="21" r="15.9155" />
        ) : arcs.map((arc, index) => (
          <circle
            key={arc.key}
            className="dsh-invest-executor-context-act-donut-seg"
            data-dim={dim && hoverKey !== arc.key}
            data-on={hoverKey === arc.key}
            cx="21"
            cy="21"
            r="15.9155"
            strokeDasharray={`${arc.len} ${100 - arc.len}`}
            strokeDashoffset={arc.offset}
            style={{ stroke: arc.color, '--act-i': index } as CSSProperties}
            onMouseEnter={() => onHoverKey?.(arc.key)}
          >
            <title>{segments.find((segment) => segment.key === arc.key)?.label ?? arc.key}</title>
          </circle>
        ))}
      </svg>
      <div className="dsh-invest-executor-context-act-donut-center">
        <b>{centerTop}</b>
        <span>{centerSub}</span>
      </div>
    </div>
  );
}

/**
 * 图例行；hover 与环图联动。
 * @param props - 行、当前 hover。
 * @returns 图例。
 */
export function SliceList({
  rows,
  hoverKey,
  onHoverKey,
}: {
  readonly rows: readonly SliceRow[];
  readonly hoverKey?: string | null;
  readonly onHoverKey?: (key: string | null) => void;
}): ReactElement {
  return (
    <div className="dsh-invest-executor-context-act-slices" onMouseLeave={() => onHoverKey?.(null)}>
      {rows.map((row) => (
        <div
          key={row.key}
          className="dsh-invest-executor-context-act-slice"
          data-on={hoverKey === row.key}
          data-dim={row.dim === true}
          tabIndex={0}
          onMouseEnter={() => onHoverKey?.(row.key)}
          onFocus={() => onHoverKey?.(row.key)}
          onBlur={() => onHoverKey?.(null)}
        >
          <span className="dsh-invest-executor-context-act-slice-dot" style={{ background: row.color }} />
          <span className="dsh-invest-executor-context-act-slice-label" title={row.label}>{row.label}</span>
          <span className="dsh-invest-executor-context-act-slice-pct">{row.pct}%</span>
          <span className="dsh-invest-executor-context-act-slice-value">{row.value}</span>
          {row.sub === undefined ? null : <span className="dsh-invest-executor-context-act-slice-sub">{row.sub}</span>}
        </div>
      ))}
    </div>
  );
}


/**
 * 一个「环图 + 图例」块；hover 在两者之间联动。
 * @param props - 标题、分段、图例、中心读数。
 * @returns 块。
 */
export function PieBlock({
  title,
  label,
  segments,
  rows,
  centerTop,
  centerSub,
  footer,
  size = 92,
}: {
  readonly title: string;
  readonly label: string;
  readonly segments: readonly DonutSegment[];
  readonly rows: readonly SliceRow[];
  readonly centerTop: string;
  readonly centerSub: string;
  readonly footer?: ReactNode;
  readonly size?: number;
}): ReactElement {
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  return (
    <div className="dsh-invest-executor-context-act-pie-block">
      <span className="dsh-invest-executor-context-act-pie-title">{title}</span>
      <div className="dsh-invest-executor-context-act-pie-row">
        <Donut
          segments={segments}
          centerTop={centerTop}
          centerSub={centerSub}
          label={label}
          size={size}
          hoverKey={hoverKey}
          onHoverKey={setHoverKey}
        />
        <SliceList rows={rows} hoverKey={hoverKey} onHoverKey={setHoverKey} />
      </div>
      {footer}
    </div>
  );
}
