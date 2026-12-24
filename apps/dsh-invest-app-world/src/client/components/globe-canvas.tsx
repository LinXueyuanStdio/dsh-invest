/**
 * 无第三方地球库的地球画布：正交投影、国界填充、自动旋转、拖动 / 缩放 / 键盘。
 *
 * 每次渲染直接遍历 Natural Earth 的 177 个轮廓（合计约 1 万个点）。画布只做绘制，
 * 命中国家由 `projection.ts` 的纯函数完成，悬停与选择都通过回调交给页面。
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { LocaleId } from 'dsh-invest/client/service';
import type { NaturalEarthCountry } from '../../shared/contracts.ts';
import {
  countryUnderPoint,
  labelPointOf,
  normalizeLon,
  projectPoint,
  shortestLonDelta,
  type GlobeView,
} from '../projection.ts';
import { NO_DATA_FILL } from '../color.ts';

const INITIAL_VIEW: GlobeView = { lon: 32, lat: 18, zoom: 1 };
const MIN_ZOOM = 0.88;
const MAX_ZOOM = 2.8;
const AUTO_ROTATE_DEG_PER_SECOND = 2.0;
const GLOBE_RADIUS_FRACTION = 0.46;
const GLOBE_CENTER_Y_FRACTION = 0.48;
const SELECTION_PULSE_MS = 900;

export interface GlobeHandle {
  zoomIn(): void;
  zoomOut(): void;
  reset(): void;
}

export interface CenterRequest {
  readonly lon: number;
  readonly lat: number;
  readonly seq: number;
}

export interface GlobeCanvasProps {
  readonly countries: readonly NaturalEarthCountry[];
  readonly fills: ReadonlyMap<string, string>;
  readonly selectedId: string | null;
  readonly hoveredId: string | null;
  readonly autoRotate: boolean;
  readonly reducedMotion: boolean;
  readonly showLabels: boolean;
  readonly locale: LocaleId;
  readonly ariaLabel: string;
  readonly active: boolean;
  readonly centerOn?: CenterRequest | null;
  onHover(id: string | null, x: number, y: number): void;
  onSelect(id: string | null): void;
  onAutoRotateChange?(next: boolean): void;
}

interface Size {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

interface DragState {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly startView: GlobeView;
  lastX: number;
  lastY: number;
  lastAt: number;
  moved: boolean;
}

interface PointerPosition {
  x: number;
  y: number;
}

interface PinchState {
  readonly distance: number;
  readonly zoom: number;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function vector2Distance(left: PointerPosition, right: PointerPosition): number {
  return Math.hypot(left.x - right.x, left.y - right.y);
}

/** 把一个环投到当前视线；返回是否画出了任何可见线段。 */
function traceRing(
  ctx: CanvasRenderingContext2D,
  ring: readonly (readonly [number, number])[],
  view: GlobeView,
  centerX: number,
  centerY: number,
  radius: number,
): boolean {
  let any = false;
  let previous: { readonly lon: number; readonly lat: number; readonly visible: boolean } | undefined;
  for (const point of ring) {
    const lon = point[0];
    const lat = point[1];
    const projected = projectPoint(lon, lat, view, centerX, centerY, radius);
    if (projected.visible) {
      const seam = previous !== undefined && Math.abs(lon - previous.lon) > 180;
      if (previous === undefined || !previous.visible || seam) {
        ctx.moveTo(projected.x, projected.y);
        any = true;
      } else {
        ctx.lineTo(projected.x, projected.y);
      }
    }
    previous = { lon, lat, visible: projected.visible };
  }
  if (any) ctx.closePath();
  return any;
}

function traceCountry(
  ctx: CanvasRenderingContext2D,
  country: NaturalEarthCountry,
  view: GlobeView,
  centerX: number,
  centerY: number,
  radius: number,
): boolean {
  const geometry = country.geometry;
  let any = false;
  if (geometry.type === 'Polygon') {
    for (const ring of geometry.coordinates) any = traceRing(ctx, ring, view, centerX, centerY, radius) || any;
    return any;
  }
  for (const polygon of geometry.coordinates) {
    for (const ring of polygon) any = traceRing(ctx, ring, view, centerX, centerY, radius) || any;
  }
  return any;
}

function drawGraticule(
  ctx: CanvasRenderingContext2D,
  view: GlobeView,
  centerX: number,
  centerY: number,
  radius: number,
): void {
  ctx.save();
  ctx.lineWidth = 0.7;
  ctx.strokeStyle = 'rgba(150, 202, 235, 0.11)';
  for (let lon = -180; lon < 180; lon += 30) {
    ctx.beginPath();
    let previousVisible = false;
    for (let lat = -84; lat <= 84; lat += 4) {
      const point = projectPoint(lon, lat, view, centerX, centerY, radius);
      if (point.visible) {
        if (!previousVisible) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      }
      previousVisible = point.visible;
    }
    ctx.stroke();
  }
  for (const lat of [-60, -30, 0, 30, 60]) {
    ctx.beginPath();
    const equator = lat === 0;
    ctx.lineWidth = equator ? 0.9 : 0.7;
    ctx.strokeStyle = equator ? 'rgba(164, 218, 250, 0.17)' : 'rgba(150, 202, 235, 0.11)';
    let previousVisible = false;
    for (let lon = -180; lon <= 180; lon += 4) {
      const point = projectPoint(lon, lat, view, centerX, centerY, radius);
      if (point.visible) {
        if (!previousVisible) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      }
      previousVisible = point.visible;
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  props: GlobeCanvasProps,
  view: GlobeView,
  centerX: number,
  centerY: number,
  radius: number,
): void {
  const zoomed = view.zoom >= 1.32 ? 5 : view.zoom >= 1.07 ? 4 : 3;
  const candidates = props.countries
    .filter((country) => country.label !== null)
    .filter((country) => country.id === props.selectedId
      || country.id === props.hoveredId
      || (props.showLabels && country.labelRank <= zoomed))
    .sort((left, right) => {
      const leftPriority = left.id === props.selectedId || left.id === props.hoveredId ? -100 : left.labelRank;
      const rightPriority = right.id === props.selectedId || right.id === props.hoveredId ? -100 : right.labelRank;
      return leftPriority - rightPriority;
    })
    .slice(0, 44);
  ctx.save();
  ctx.font = '500 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (const country of candidates) {
    const label = labelPointOf(country);
    const point = projectPoint(label[0], label[1], view, centerX, centerY, radius);
    if (!point.visible || point.depth < 0.18) continue;
    if (Math.hypot(point.x - centerX, point.y - centerY) > radius * view.zoom * 0.94) continue;
    const name = props.locale === 'zh' && country.nameZh !== null && country.nameZh !== '' ? country.nameZh : country.name;
    if (name.length > 24) continue;
    const width = ctx.measureText(name).width + 10;
    const box = { x: point.x, y: point.y, w: width, h: 16 };
    const collides = placed.some((one) => Math.abs(one.x - box.x) < (one.w + box.w) / 2
      && Math.abs(one.y - box.y) < (one.h + box.h) / 2);
    if (collides) continue;
    placed.push(box);
    const active = country.id === props.selectedId || country.id === props.hoveredId;
    ctx.lineWidth = active ? 3.5 : 3;
    ctx.strokeStyle = 'rgba(2, 11, 20, 0.86)';
    ctx.strokeText(name, point.x, point.y);
    ctx.fillStyle = active ? '#fff3c4' : 'rgba(230, 243, 252, 0.88)';
    ctx.fillText(name, point.x, point.y);
  }
  ctx.restore();
}

function renderGlobe(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  size: Size,
  view: GlobeView,
  props: GlobeCanvasProps,
  selectionPulse: { readonly id: string; readonly at: number } | null,
): void {
  const { width, height, dpr } = size;
  if (width < 2 || height < 2) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const centerX = width / 2;
  const centerY = height * GLOBE_CENTER_Y_FRACTION;
  const radius = Math.min(width, height) * GLOBE_RADIUS_FRACTION;
  const scaled = radius * view.zoom;

  const halo = ctx.createRadialGradient(centerX, centerY, scaled * 0.93, centerX, centerY, scaled * 1.16);
  halo.addColorStop(0, 'rgba(74, 151, 200, 0.12)');
  halo.addColorStop(0.48, 'rgba(70, 136, 176, 0.055)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, height);

  const ocean = ctx.createRadialGradient(
    centerX - scaled * 0.35,
    centerY - scaled * 0.4,
    scaled * 0.08,
    centerX,
    centerY,
    scaled * 1.04,
  );
  ocean.addColorStop(0, '#3b7f9b');
  ocean.addColorStop(0.42, '#225c78');
  ocean.addColorStop(0.78, '#123950');
  ocean.addColorStop(1, '#071b2b');
  ctx.beginPath();
  ctx.arc(centerX, centerY, scaled, 0, Math.PI * 2);
  ctx.fillStyle = ocean;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(centerX, centerY, scaled, 0, Math.PI * 2);
  ctx.clip();

  drawGraticule(ctx, view, centerX, centerY, radius);

  for (const country of props.countries) {
    ctx.beginPath();
    const hasVisible = traceCountry(ctx, country, view, centerX, centerY, radius);
    if (!hasVisible) continue;
    ctx.fillStyle = props.fills.get(country.id) ?? NO_DATA_FILL;
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(4, 18, 29, 0.66)';
    ctx.lineWidth = 0.72;
    ctx.stroke();
  }

  const shade = ctx.createRadialGradient(
    centerX - scaled * 0.3,
    centerY - scaled * 0.34,
    scaled * 0.06,
    centerX,
    centerY,
    scaled * 1.08,
  );
  shade.addColorStop(0, 'rgba(255, 237, 197, 0.12)');
  shade.addColorStop(0.27, 'rgba(255, 229, 183, 0.025)');
  shade.addColorStop(0.48, 'rgba(0, 0, 0, 0)');
  shade.addColorStop(0.72, 'rgba(1, 7, 12, 0.13)');
  shade.addColorStop(1, 'rgba(1, 6, 11, 0.58)');
  ctx.fillStyle = shade;
  ctx.fillRect(centerX - scaled, centerY - scaled, scaled * 2, scaled * 2);

  const glow = ctx.createRadialGradient(
    centerX - scaled * 0.4,
    centerY - scaled * 0.46,
    0,
    centerX - scaled * 0.34,
    centerY - scaled * 0.39,
    scaled * 0.48,
  );
  glow.addColorStop(0, 'rgba(255, 241, 211, 0.13)');
  glow.addColorStop(0.3, 'rgba(255, 232, 190, 0.045)');
  glow.addColorStop(1, 'rgba(255, 232, 190, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(centerX - scaled, centerY - scaled, scaled * 2, scaled * 2);

  const highlight = props.hoveredId !== null && props.hoveredId !== props.selectedId
    ? props.countries.find((country) => country.id === props.hoveredId)
    : props.selectedId !== null
      ? props.countries.find((country) => country.id === props.selectedId)
      : undefined;
  if (highlight !== undefined) {
    ctx.save();
    ctx.beginPath();
    if (traceCountry(ctx, highlight, view, centerX, centerY, radius)) {
      const selected = highlight.id === props.selectedId;
      ctx.fillStyle = selected ? 'rgba(255, 236, 169, 0.09)' : 'rgba(255, 255, 255, 0.12)';
      ctx.fill('evenodd');
      ctx.strokeStyle = selected ? '#ffe6a2' : 'rgba(255, 255, 255, 0.94)';
      ctx.lineWidth = selected ? 1.7 : 1.35;
      ctx.shadowColor = selected ? 'rgba(255, 215, 122, 0.8)' : 'rgba(255, 255, 255, 0.7)';
      ctx.shadowBlur = selected ? 10 : 7;
      ctx.stroke();
    }
    ctx.restore();
  }

  const atmosphere = ctx.createRadialGradient(centerX, centerY, scaled * 0.79, centerX, centerY, scaled);
  atmosphere.addColorStop(0, 'rgba(0, 0, 0, 0)');
  atmosphere.addColorStop(0.82, 'rgba(0, 0, 0, 0)');
  atmosphere.addColorStop(1, 'rgba(135, 215, 250, 0.18)');
  ctx.fillStyle = atmosphere;
  ctx.fillRect(centerX - scaled, centerY - scaled, scaled * 2, scaled * 2);

  if (selectionPulse !== null && !props.reducedMotion) {
    const country = props.countries.find((one) => one.id === selectionPulse.id);
    if (country !== undefined) {
      const [lon, lat] = labelPointOf(country);
      const point = projectPoint(lon, lat, view, centerX, centerY, radius);
      const elapsed = performance.now() - selectionPulse.at;
      if (point.visible && point.depth > 0.16 && elapsed >= 0 && elapsed < SELECTION_PULSE_MS) {
        const phase = elapsed / SELECTION_PULSE_MS;
        const ringRadius = 5 + (1 - Math.pow(1 - phase, 3)) * Math.min(34, scaled * 0.095);
        ctx.save();
        ctx.beginPath();
        ctx.arc(point.x, point.y, ringRadius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(238, 197, 128, ${0.58 * (1 - phase)})`;
        ctx.lineWidth = 1.5 - phase * 0.75;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(point.x, point.y, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 232, 187, ${0.72 * (1 - phase * 0.5)})`;
        ctx.fill();
        ctx.restore();
      }
    }
  }
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(centerX, centerY, scaled, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(164, 224, 250, 0.3)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(centerX, centerY, scaled - 1.2, Math.PI * 1.02, Math.PI * 1.46);
  ctx.strokeStyle = 'rgba(238, 193, 118, 0.4)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(centerX, centerY, scaled - 1.2, Math.PI * 0.08, Math.PI * 0.3);
  ctx.strokeStyle = 'rgba(160, 224, 250, 0.25)';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.restore();

  drawLabels(ctx, props, view, centerX, centerY, radius);
  // 让画布保持「已绘制」标记，e2e 与调试能确认不是空壳。
  canvas.dataset['globeRendered'] = 'true';
}

/**
 * 地球画布。`fills` 由页面按指标和色阶算好：缺失数据不填，保留 `NO_DATA_FILL`。
 */
export const GlobeCanvas = forwardRef<GlobeHandle, GlobeCanvasProps>(function GlobeCanvas(props, ref) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const sizeRef = useRef<Size>({ width: 0, height: 0, dpr: 1 });
  const viewRef = useRef<GlobeView>({ ...INITIAL_VIEW });
  const targetRef = useRef<GlobeView | null>(null);
  const inertiaRef = useRef<{ lon: number; lat: number } | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const dragRef = useRef<DragState | null>(null);
  const pointersRef = useRef(new Map<number, PointerPosition>());
  const pinchRef = useRef<PinchState | null>(null);
  const insideRef = useRef(false);
  const lastKeyboardAtRef = useRef(0);
  const selectedPulseRef = useRef<{ id: string; at: number } | null>(null);
  const lastSelectedRef = useRef<string | null>(props.selectedId);

  const draw = useCallback((): void => {
    const ctx = ctxRef.current;
    const canvas = canvasRef.current;
    if (ctx === null || canvas === null) return;
    renderGlobe(ctx, canvas, sizeRef.current, viewRef.current, propsRef.current, selectedPulseRef.current);
  }, []);

  const applyZoom = useCallback((factor: number): void => {
    const view = viewRef.current;
    view.zoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    targetRef.current = null;
    inertiaRef.current = null;
    draw();
  }, [draw]);

  useImperativeHandle(ref, () => ({
    zoomIn() { applyZoom(1.18); },
    zoomOut() { applyZoom(1 / 1.18); },
    reset() {
      inertiaRef.current = null;
      targetRef.current = { ...INITIAL_VIEW };
    },
  }), [applyZoom]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const frame = frameRef.current;
    if (canvas === null || frame === null) return undefined;
    try {
      ctxRef.current = canvas.getContext('2d');
    } catch {
      ctxRef.current = null;
    }
    const resize = (): void => {
      const rect = frame.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);
      if (sizeRef.current.width === width && sizeRef.current.height === height && sizeRef.current.dpr === dpr) return;
      sizeRef.current = { width, height, dpr };
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      draw();
    };
    resize();
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize);
      observer.observe(frame);
    }
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const factor = Math.exp(-event.deltaY * 0.0012);
      applyZoom(factor);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer?.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      ctxRef.current = null;
    };
  }, [draw, applyZoom]);

  useEffect(() => {
    draw();
  }, [
    draw,
    props.countries,
    props.fills,
    props.selectedId,
    props.hoveredId,
    props.showLabels,
    props.locale,
  ]);

  useEffect(() => {
    if (lastSelectedRef.current === props.selectedId) return;
    lastSelectedRef.current = props.selectedId;
    selectedPulseRef.current = props.selectedId !== null && !props.reducedMotion
      ? { id: props.selectedId, at: performance.now() }
      : null;
  }, [props.selectedId, props.reducedMotion]);

  useEffect(() => {
    if (props.centerOn === undefined || props.centerOn === null) return;
    inertiaRef.current = null;
    targetRef.current = {
      lon: normalizeLon(props.centerOn.lon),
      lat: clamp(props.centerOn.lat, -54, 54),
      zoom: Math.max(viewRef.current.zoom, 1.32),
    };
  }, [props.centerOn]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number): void => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const view = viewRef.current;
      const p = propsRef.current;
      let dirty = false;
      if (targetRef.current !== null) {
        const target = targetRef.current;
        const weight = 1 - Math.exp(-dt * 6.5);
        const lonDelta = shortestLonDelta(view.lon, target.lon);
        view.lon = normalizeLon(view.lon + lonDelta * weight);
        view.lat += (target.lat - view.lat) * weight;
        view.zoom += (target.zoom - view.zoom) * weight;
        if (Math.abs(lonDelta) < 0.25 && Math.abs(target.lat - view.lat) < 0.2 && Math.abs(target.zoom - view.zoom) < 0.005) {
          view.lon = target.lon;
          view.lat = target.lat;
          view.zoom = target.zoom;
          targetRef.current = null;
        }
        dirty = true;
      } else if (inertiaRef.current !== null && dragRef.current === null) {
        const inertia = inertiaRef.current;
        view.lon = normalizeLon(view.lon + inertia.lon * dt);
        view.lat = clamp(view.lat + inertia.lat * dt, -80, 80);
        const damping = Math.exp(-dt * 3.4);
        inertia.lon *= damping;
        inertia.lat *= damping;
        if (Math.abs(inertia.lon) < 0.6 && Math.abs(inertia.lat) < 0.6) inertiaRef.current = null;
        dirty = true;
      } else if (
        p.active
        && p.autoRotate
        && !p.reducedMotion
        && !insideRef.current
        && performance.now() - lastKeyboardAtRef.current > 4000
        && dragRef.current === null
        && typeof document !== 'undefined'
        && !document.hidden
      ) {
        view.lon = normalizeLon(view.lon + AUTO_ROTATE_DEG_PER_SECOND * dt);
        dirty = true;
      }
      if (selectedPulseRef.current !== null) {
        if (performance.now() - selectedPulseRef.current.at < SELECTION_PULSE_MS && !p.reducedMotion) dirty = true;
        else selectedPulseRef.current = null;
      }
      if (dirty) draw();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); };
  }, [draw]);

  const pickAt = useCallback((x: number, y: number): string | undefined => {
    const size = sizeRef.current;
    if (size.width < 2) return undefined;
    const centerX = size.width / 2;
    const centerY = size.height * GLOBE_CENTER_Y_FRACTION;
    const radius = Math.min(size.width, size.height) * GLOBE_RADIUS_FRACTION;
    return countryUnderPoint(
      x,
      y,
      viewRef.current,
      centerX,
      centerY,
      radius,
      propsRef.current.countries,
    )?.id;
  }, []);

  const rotateBy = useCallback((lonDelta: number, latDelta: number): void => {
    const view = viewRef.current;
    view.lon = normalizeLon(view.lon + lonDelta);
    view.lat = clamp(view.lat + latDelta, -80, 80);
    targetRef.current = null;
    inertiaRef.current = null;
    draw();
  }, [draw]);

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    pointersRef.current.set(event.pointerId, point);
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      /* 老浏览器没有指针捕获 */
    }
    targetRef.current = null;
    inertiaRef.current = null;
    propsRef.current.onHover(null, point.x, point.y);
    if (pointersRef.current.size === 1) {
      dragRef.current = {
        pointerId: event.pointerId,
        startX: point.x,
        startY: point.y,
        startView: { ...viewRef.current },
        lastX: point.x,
        lastY: point.y,
        lastAt: performance.now(),
        moved: false,
      };
      pinchRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const points = [...pointersRef.current.values()];
      if (points[0] !== undefined && points[1] !== undefined) {
        pinchRef.current = { distance: Math.max(1, vector2Distance(points[0], points[1])), zoom: viewRef.current.zoom };
      }
      dragRef.current = null;
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (pointersRef.current.has(event.pointerId)) {
      pointersRef.current.set(event.pointerId, { x, y });
    }
    const pointers = pointersRef.current;
    if (pointers.size >= 2 && pinchRef.current !== null) {
      const list = [...pointers.values()];
      if (list[0] !== undefined && list[1] !== undefined) {
        const distance = Math.max(1, vector2Distance(list[0], list[1]));
        viewRef.current.zoom = clamp(pinchRef.current.zoom * distance / pinchRef.current.distance, MIN_ZOOM, MAX_ZOOM);
        draw();
      }
      return;
    }
    const drag = dragRef.current;
    if (drag !== null && drag.pointerId === event.pointerId) {
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      if (Math.hypot(dx, dy) > 4) drag.moved = true;
      const size = sizeRef.current;
      const radius = Math.max(1, Math.min(size.width, size.height) * GLOBE_RADIUS_FRACTION);
      const degreesPerPx = 180 / (Math.PI * radius * viewRef.current.zoom);
      viewRef.current.lon = normalizeLon(drag.startView.lon - dx * degreesPerPx);
      viewRef.current.lat = clamp(drag.startView.lat + dy * degreesPerPx, -80, 80);
      const now = performance.now();
      const elapsed = Math.max(1, now - drag.lastAt) / 1000;
      const lonVelocity = -(x - drag.lastX) * degreesPerPx / elapsed;
      const latVelocity = (y - drag.lastY) * degreesPerPx / elapsed;
      drag.lastX = x;
      drag.lastY = y;
      drag.lastAt = now;
      if (drag.moved) {
        inertiaRef.current = { lon: lonVelocity, lat: latVelocity };
        draw();
        if (propsRef.current.hoveredId !== null) propsRef.current.onHover(null, x, y);
      }
      return;
    }
    if (!propsRef.current.active) return;
    const hit = pickAt(x, y) ?? null;
    propsRef.current.onHover(hit, x, y);
  };

  const endPointer = (event: ReactPointerEvent<HTMLCanvasElement>, cancel: boolean): void => {
    const canvas = event.currentTarget;
    pointersRef.current.delete(event.pointerId);
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      /* 没捕获 */
    }
    if (pointersRef.current.size < 2) pinchRef.current = null;
    const drag = dragRef.current;
    if (drag !== null && drag.pointerId === event.pointerId) {
      dragRef.current = null;
      if (!cancel && !drag.moved) {
        const rect = canvas.getBoundingClientRect();
        const hit = pickAt(event.clientX - rect.left, event.clientY - rect.top) ?? null;
        propsRef.current.onSelect(hit);
      } else if (!cancel && drag.moved) {
        const inertia = inertiaRef.current;
        if (inertia !== null && propsRef.current.reducedMotion) inertiaRef.current = null;
      } else {
        inertiaRef.current = null;
      }
    }
    if (pointersRef.current.size === 1) {
      const remaining = [...pointersRef.current.entries()][0];
      if (remaining !== undefined) {
        dragRef.current = {
          pointerId: remaining[0],
          startX: remaining[1].x,
          startY: remaining[1].y,
          startView: { ...viewRef.current },
          lastX: remaining[1].x,
          lastY: remaining[1].y,
          lastAt: performance.now(),
          moved: true,
        };
      }
    }
  };

  const onPointerEnter = (): void => { insideRef.current = true; };
  const onPointerLeave = (): void => {
    insideRef.current = false;
    if (pointersRef.current.size === 0) propsRef.current.onHover(null, 0, 0);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>): void => {
    lastKeyboardAtRef.current = performance.now();
    switch (event.key) {
      case 'ArrowLeft':
        rotateBy(-8, 0);
        break;
      case 'ArrowRight':
        rotateBy(8, 0);
        break;
      case 'ArrowUp':
        rotateBy(0, 6);
        break;
      case 'ArrowDown':
        rotateBy(0, -6);
        break;
      case '+':
      case '=':
        applyZoom(1.18);
        break;
      case '-':
      case '_':
        applyZoom(1 / 1.18);
        break;
      case ' ':
        props.onAutoRotateChange?.(!props.autoRotate);
        break;
      case 'Enter': {
        const size = sizeRef.current;
        const hit = pickAt(size.width / 2, size.height * GLOBE_CENTER_Y_FRACTION);
        if (hit !== undefined) props.onSelect(hit);
        break;
      }
      case 'Escape':
        props.onSelect(null);
        props.onHover(null, 0, 0);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  return (
    <div ref={frameRef} className="dsh-invest-world-globe-canvas-frame">
      <canvas
        ref={canvasRef}
        className="dsh-invest-world-globe-canvas"
        data-testid="world-globe-canvas"
        tabIndex={0}
        role="img"
        aria-label={props.ariaLabel}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown + - Space Enter Escape"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => { endPointer(event, false); }}
        onPointerCancel={(event) => { endPointer(event, true); }}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onKeyDown={onKeyDown}
      />
    </div>
  );
});
