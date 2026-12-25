import type { GlobeCanvasProps } from '../components/globe-canvas.tsx';
import { labelPointOf, projectPoint, type GlobeView } from '../projection.ts';

export interface LabelBounds {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly obstacles: readonly { x: number; y: number; w: number; h: number }[];
}

export interface Reading {
  readonly value: string;
  readonly year: string;
}

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

/** 固定字号的屏幕标注，优先展示选中国家，再按制图优先级避让。 */
export function drawLabels(
  ctx: CanvasRenderingContext2D, props: GlobeCanvasProps, view: GlobeView,
  cx: number, cy: number, radius: number, height: number, pulse: number,
) {
  const width = cx * 2;
  const compact = width < 620;
  const limit = compact ? 3 : view.zoom > 1.35 ? 9 : 6;
  const { top, right, bottom, obstacles } = props.bounds;
  const placed: { id: string; x: number; y: number; w: number; h: number }[] = [];
  const priority = (id: string, rank: number) => id === props.selectedId ? -2 : id === props.hoveredId ? -1 : rank;
  const candidates = props.countries.filter(country => country.label && (
    country.id === props.selectedId || country.id === props.hoveredId ||
    (props.showLabels && props.readings.has(country.id))
  )).sort((a, b) => priority(a.id, a.labelRank) - priority(b.id, b.labelRank));
  ctx.save();
  ctx.textBaseline = 'middle';
  for (const country of candidates) {
    const selected = country.id === props.selectedId;
    const active = selected || country.id === props.hoveredId;
    const [lon, lat] = labelPointOf(country);
    const point = projectPoint(lon, lat, view, cx, cy, radius);
    if (point.depth < (active ? .12 : .42)) continue;
    const reading = props.readings.get(country.id);
    const name = (props.locale === 'zh' && country.nameZh) || country.name;
    const title = name.length > 13 ? country.id : name;
    const value = reading?.value ?? '—';
    const year = reading?.year ?? '';
    ctx.font = '500 11px ' + FONT;
    const titleWidth = ctx.measureText(title).width + ctx.measureText(year).width + 12;
    ctx.font = '600 14px ' + FONT;
    const w = Math.ceil(Math.max(titleWidth, ctx.measureText(value).width) + 18);
    // 连续偏移，经过中央经线时不在左右两侧跳变。
    const bias = Math.min(1, Math.max(-1, (point.x - cx) / (radius * .48)));
    const x = Math.min(right - w - 7, Math.max(7, point.x - w / 2 + bias * (w / 2 + 16)));
    const y = point.y - (compact ? 57 : 65);
    if (point.x < 0 || point.x > right || y < top || point.y > Math.min(height, bottom) - 6) continue;
    if (obstacles.some(b => x < b.x + b.w + 6 && x + w + 6 > b.x && y < b.y + b.h && point.y > b.y - 6)) continue;
    if (placed.some(b => x < b.x + b.w + 32 && x + w + 32 > b.x && Math.abs(y - b.y) < 69)) continue;
    placed.push({ id: country.id, x, y, w, h: 43 });
    const accent = selected ? '#ffda83' : '#a6edff';
    ctx.globalAlpha = active ? 1 : Math.min(1, (point.depth - .42) * 7);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(point.x, point.y);
    ctx.lineTo(Math.max(x + 6, Math.min(x + w - 6, point.x)), y + 43);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(point.x, point.y, active ? 4 : 3, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.strokeStyle = '#072139';
    ctx.stroke();
    if (selected && pulse < 1) {
      ctx.globalAlpha = 1 - pulse;
      ctx.strokeStyle = accent;
      ctx.beginPath();
      ctx.arc(point.x, point.y, 6 + pulse * 24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.beginPath();
    ctx.roundRect(x + .5, y + .5, w, 43, 7);
    ctx.fillStyle = 'rgba(3, 15, 32, .88)';
    ctx.fill();
    ctx.strokeStyle = active ? accent : 'rgba(164,218,255,.43)';
    ctx.stroke();
    ctx.fillStyle = active ? accent : '#f1faff';
    ctx.fillText(value, x + 9, y + 30);
    ctx.font = '500 11px ' + FONT;
    ctx.fillStyle = '#d0e7fa';
    ctx.fillText(title, x + 9, y + 13);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#9fbcd3';
    ctx.fillText(year, x + w - 8, y + 13);
    ctx.textAlign = 'left';
    if (placed.length >= limit) break;
  }
  ctx.restore();
  return placed;
}
