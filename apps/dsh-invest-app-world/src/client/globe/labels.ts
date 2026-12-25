import type { MarketQuote } from '../markets.ts';
import type { GlobeFrame } from './framing.ts';
import type { GlobeCanvasProps } from '../components/globe-canvas.tsx';
import { projectPoint, type GlobeView } from '../projection.ts';

export interface Reading {
  readonly metric?: string;
  readonly movementInk?: string;
  readonly quote?: MarketQuote;
  readonly value: string;
  readonly year: string;
}

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

/** 只在长指标超出单行预算时省略，完整名称仍可在悬停卡里查看。 */
function fitMetric(ctx: CanvasRenderingContext2D, name: string, limit: number) {
  if (ctx.measureText(name).width <= limit) return name;
  const chars = Array.from(name);
  let left = 0;
  let right = chars.length;
  while (right - left > 1) {
    const mid = (left + right) >> 1;
    if (ctx.measureText(chars.slice(0, mid).join('') + '…').width <= limit) left = mid;
    else right = mid;
  }
  return chars.slice(0, left).join('').trimEnd() + '…';
}

/** 固定字号的屏幕标注，优先展示选中国家，再按制图优先级避让。 */
export function drawLabels(
  ctx: CanvasRenderingContext2D, props: GlobeCanvasProps, view: GlobeView,
  { cx, cy, radius }: GlobeFrame, pulse: number,
) {
  const { left = 0, top, right, bottom, obstacles } = props.bounds;
  const compact = right - left < 620 || bottom - top < 410;
  const limit = radius < 150 ? 2 : compact ? 3 : view.zoom > 1.35 ? 8 : 5;
  const h = 59;
  const stem = compact ? 12 : 18;
  const placed: { id: string; x: number; y: number; w: number; h: number }[] = [];
  const priority = (id: string, rank: number) => id === props.selectedId ? -2 : id === props.hoveredId ? -1 : rank;
  const activeLabel = (id: string) => id === props.selectedId || id === props.hoveredId;
  const candidates = [];
  for (const country of props.countries) {
    const { id, label, labelRank } = country;
    if (!label || (!activeLabel(id) && !(props.showLabels && props.readings.has(id)))) continue;
    if (props.readings.get(id)?.quote?.anchor) continue;
    const name = (props.locale === 'zh' && country.nameZh) || country.name;
    candidates.push({ id, label, labelRank, name });
  }
  for (const [id, reading] of props.readings) {
    const point = reading.quote?.anchor;
    if (point && (props.showLabels || activeLabel(id))) {
      candidates.push({ id, label: [point.lon, point.lat] as const, labelRank: 3, name: point[props.locale] });
    }
  }
  candidates.sort((a, b) => priority(a.id, a.labelRank) - priority(b.id, b.labelRank));
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = '500 11px ' + FONT;
  const maxWidth = compact ? 137 : 172;
  const defaultLabel = fitMetric(ctx, props.metricLabel, maxWidth);
  const defaultWidth = ctx.measureText(defaultLabel).width;
  for (const country of candidates) {
    const selected = country.id === props.selectedId;
    const active = selected || country.id === props.hoveredId;
    const [lon, lat] = country.label;
    const point = projectPoint(lon, lat, view, cx, cy, radius);
    if (point.depth < (active ? .12 : .42)) continue;
    const reading = props.readings.get(country.id);
    const { name } = country;
    const title = name.length > 13 ? country.id : name;
    const value = reading?.value ?? '—';
    const year = reading?.year ?? '';
    ctx.font = '500 11px ' + FONT;
    const metric = reading?.metric ? fitMetric(ctx, reading.metric, maxWidth) : defaultLabel;
    const metricWidth = reading?.metric ? ctx.measureText(metric).width : defaultWidth;
    const titleWidth = ctx.measureText(title).width + ctx.measureText(year).width + 12;
    ctx.font = '600 15px ' + FONT;
    const w = Math.ceil(Math.max(titleWidth, metricWidth, ctx.measureText(value).width) + 20);
    if (w + 14 > right - left || point.x < left || point.x > right || point.y < top + 5 || point.y > bottom - 6) continue;
    // 连续偏移，经过中央经线时不在左右两侧跳变。
    const bias = Math.min(1, Math.max(-1, (point.x - cx) / (radius * .48)));
    const x = Math.min(right - w - 7, Math.max(left + 7, point.x - w / 2 + bias * (w / 2 + 16)));
    const above = point.y - stem - h;
    const below = point.y + stem;
    const y = [above, below].find(edge => {
      if (edge < top || edge + h > bottom - 6) return false;
      const low = Math.min(edge, point.y);
      const high = Math.max(edge + h, point.y);
      if (obstacles.some(b => x < b.x + b.w + 6 && x + w + 6 > b.x && low < b.y + b.h && high > b.y - 6)) return false;
      return !placed.some(b => x < b.x + b.w + 18 && x + w + 18 > b.x && low < b.y + b.h + 10 && high > b.y - 10);
    });
    if (y === undefined) continue;
    placed.push({ id: country.id, x, y, w, h });
    const accent = selected ? '#ffda83' : '#a6edff';
    ctx.globalAlpha = active ? 1 : Math.min(1, (point.depth - .42) * 7);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(point.x, point.y);
    ctx.lineTo(Math.max(x + 6, Math.min(x + w - 6, point.x)), y === above ? y + h : y);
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
    ctx.roundRect(x + .5, y + .5, w, h, 8);
    ctx.fillStyle = 'rgba(3, 15, 32, .91)';
    ctx.fill();
    ctx.strokeStyle = active ? accent : 'rgba(164,218,255,.43)';
    ctx.stroke();
    ctx.fillStyle = (!reading?.quote && reading?.movementInk) || (active ? accent : '#f1faff');
    ctx.fillText(value, x + 10, y + 46);
    ctx.font = '500 11px ' + FONT;
    ctx.fillStyle = '#b1d5e9';
    ctx.fillText(metric, x + 10, y + 28);
    ctx.fillStyle = '#eff8ff';
    ctx.fillText(title, x + 10, y + 13);
    ctx.textAlign = 'right';
    ctx.fillStyle = (reading?.quote && reading.movementInk) || '#9fbcd3';
    ctx.fillText(year, x + w - 8, y + 13);
    ctx.textAlign = 'left';
    if (placed.length >= limit) break;
  }
  ctx.restore();
  return placed;
}
