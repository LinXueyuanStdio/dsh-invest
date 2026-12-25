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
  normalizeLon,
  projectPoint,
  shortestLonDelta,
  type GlobeView,
} from '../projection.ts';
import { NO_DATA_FILL } from '../color.ts';
import { createEarth } from '../globe/scene.ts';
import { easeFrame, frameGlobe, type GlobeBounds, type GlobeFrame } from '../globe/framing.ts';
import { drawLabels, type Reading } from '../globe/labels.ts';

const INITIAL_VIEW: GlobeView = { lon: 58, lat: 23, zoom: 1 };
const MIN_ZOOM = 0.88;
const MAX_ZOOM = 2.8;
const AUTO_ROTATE_DEG_PER_SECOND = 2.0;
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
  readonly bounds: GlobeBounds;
  readonly metricLabel: string;
  readonly readings: ReadonlyMap<string, Reading>;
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
  readonly hit?: string;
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

/** WebGL2 不可用时，保留选点与数据阅读。 */
function drawFallback(
  ctx: CanvasRenderingContext2D, props: GlobeCanvasProps, view: GlobeView,
  cx: number, cy: number, radius: number,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius * view.zoom, 0, Math.PI * 2);
  ctx.fillStyle = '#0b3657';
  ctx.fill();
  ctx.clip();
  for (const country of props.countries) {
    ctx.beginPath();
    if (!traceCountry(ctx, country, view, cx, cy, radius)) continue;
    ctx.fillStyle = props.fills.get(country.id) ?? NO_DATA_FILL;
    ctx.fill('evenodd');
    ctx.strokeStyle = country.id === props.selectedId ? '#ffda83' : country.id === props.hoveredId ? '#fff' : '#061831';
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 地球画布。`fills` 由页面按指标和色阶算好：缺失数据不填，保留 `NO_DATA_FILL`。
 */
export const GlobeCanvas = forwardRef<GlobeHandle, GlobeCanvasProps>(function GlobeCanvas(props, ref) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<ReturnType<typeof createEarth>>(null);
  const elapsedRef = useRef(0);
  const labelsRef = useRef<ReturnType<typeof drawLabels>>([]);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const sizeRef = useRef<Size>({ width: 0, height: 0, dpr: 1 });
  const propsRef = useRef(props);
  propsRef.current = props;
  const frameNow = useRef<GlobeFrame | null>(null);
  const frameGoal = useRef<GlobeFrame | null>(null);
  const reframe = useCallback(() => {
    const { width, height } = sizeRef.current;
    const { bounds, reducedMotion } = propsRef.current;
    frameGoal.current = frameGlobe(width, height, bounds);
    if (reducedMotion || !frameNow.current) frameNow.current = frameGoal.current;
  }, []);
  const viewRef = useRef<GlobeView>({ ...INITIAL_VIEW });
  const targetRef = useRef<GlobeView | null>(null);
  const inertiaRef = useRef<{ lon: number; lat: number } | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const pointersRef = useRef(new Map<number, PointerPosition>());
  const pinchRef = useRef<PinchState | null>(null);
  const insideRef = useRef(false);
  const lastKeyboardAtRef = useRef(-Infinity);
  const selectedPulseRef = useRef<{ id: string; at: number } | null>(null);
  const lastSelectedRef = useRef<string | null>(props.selectedId);

  const draw = useCallback((): void => {
    const ctx = ctxRef.current;
    const canvas = canvasRef.current;
    if (ctx === null || canvas === null) return;
    const { width, height, dpr } = sizeRef.current;
    if (width < 2 || height < 2) return;
    if (!frameNow.current) return;
    const { cx, cy, radius } = frameNow.current;
    const p = propsRef.current;
    const view = viewRef.current;
    const scene = sceneRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (scene) scene.render(p, view, width, height, cx, cy, radius, elapsedRef.current);
    else drawFallback(ctx, p, view, cx, cy, radius);
    const pulse = selectedPulseRef.current;
    const progress = pulse && !p.reducedMotion ? (performance.now() - pulse.at) / SELECTION_PULSE_MS : 1;
    labelsRef.current = drawLabels(ctx, p, view, frameNow.current, progress);
    canvas.dataset['globeRendered'] = 'true';
  }, []);

  const applyZoom = useCallback((factor: number, immediate = false): void => {
    const view = viewRef.current;
    const zoom = clamp((targetRef.current?.zoom ?? view.zoom) * factor, MIN_ZOOM, MAX_ZOOM);
    if (immediate || propsRef.current.reducedMotion) {
      view.zoom = zoom;
      targetRef.current = null;
      draw();
    } else {
      targetRef.current = { ...view, zoom };
    }
    inertiaRef.current = null;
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
    const overlay = overlayRef.current;
    if (!canvas || !frame || !overlay) return undefined;
    ctxRef.current = overlay.getContext('2d');
    let scene: ReturnType<typeof createEarth> = null;
    try {
      scene = createEarth(canvas);
    } catch {
      // 浏览器可能暴露 WebGL2，却拒绝分配新的上下文。
    }
    sceneRef.current = scene;
    canvas.dataset['renderer'] = scene ? 'three' : 'fallback';
    const lost = (event: Event) => {
      event.preventDefault();
      sceneRef.current = null;
      canvas.dataset['renderer'] = 'fallback';
      draw();
    };
    const restored = () => {
      sceneRef.current = scene;
      canvas.dataset['renderer'] = 'three';
      draw();
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    const resize = (): void => {
      const rect = frame.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);
      sizeRef.current = { width, height, dpr };
      reframe();
      scene?.resize(width, height, dpr);
      overlay.width = Math.max(1, Math.round(width * dpr));
      overlay.height = Math.max(1, Math.round(height * dpr));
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
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      scene?.dispose();
      sceneRef.current = null;
      ctxRef.current = null;
    };
  }, [draw, applyZoom, reframe]);

  useEffect(() => {
    reframe();
    if (props.reducedMotion) draw();
  }, [props.bounds, props.reducedMotion, reframe, draw]);

  useEffect(() => {
    draw();
  }, [
    draw,
    props.countries,
    props.fills,
    props.readings,
    props.metricLabel,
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
      zoom: Math.max(viewRef.current.zoom, 1.065),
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
      if (!p.active || document.hidden) {
        raf = requestAnimationFrame(tick);
        return;
      }
      if (p.reducedMotion) inertiaRef.current = null;
      let dirty = false;
      if (frameGoal.current && frameNow.current && frameNow.current !== frameGoal.current) {
        frameNow.current = easeFrame(frameNow.current, frameGoal.current, dt);
        dirty = true;
      }
      if (targetRef.current !== null) {
        const target = targetRef.current;
        const weight = p.reducedMotion ? 1 : 1 - Math.exp(-dt * 9);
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
        p.autoRotate
        && !p.reducedMotion
        && !insideRef.current
        && performance.now() - lastKeyboardAtRef.current > 4000
        && dragRef.current === null
      ) {
        elapsedRef.current += dt;
        view.lon = normalizeLon(view.lon + AUTO_ROTATE_DEG_PER_SECOND * dt);
        dirty = true;
      }
      if (selectedPulseRef.current !== null) {
        if (performance.now() - selectedPulseRef.current.at < SELECTION_PULSE_MS && !p.reducedMotion) dirty = true;
        else selectedPulseRef.current = null;
      }
      if (dirty || sceneRef.current?.transitioning()) draw();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); };
  }, [draw]);

  const pickAt = useCallback((x: number, y: number, includeLabels = true): string | undefined => {
    if (includeLabels) {
      const label = labelsRef.current.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      if (label) return label.id;
    }
    if (!frameNow.current) return undefined;
    const { cx, cy, radius } = frameNow.current;
    return countryUnderPoint(
      x, y, viewRef.current, cx, cy, radius,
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
        hit: pickAt(point.x, point.y),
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
      const radius = Math.max(1, frameNow.current?.radius ?? 1);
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
        inertiaRef.current = { lon: clamp(lonVelocity, -280, 280), lat: clamp(latVelocity, -180, 180) };
        draw();
        if (propsRef.current.hoveredId !== null) propsRef.current.onHover(null, x, y);
      }
      return;
    }
    if (!propsRef.current.active || event.pointerType === 'touch') return;
    inertiaRef.current = null;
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
        propsRef.current.onSelect(drag.hit ?? null);
      } else if (!cancel && drag.moved) {
        const inertia = inertiaRef.current;
        if (inertia !== null && (propsRef.current.reducedMotion || performance.now() - drag.lastAt > 100)) inertiaRef.current = null;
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
        applyZoom(1.18, true);
        break;
      case '-':
      case '_':
        applyZoom(1 / 1.18, true);
        break;
      case ' ':
        props.onAutoRotateChange?.(!props.autoRotate);
        break;
      case 'Enter': {
        if (!frameNow.current) return;
        const { cx, cy } = frameNow.current;
        const hit = pickAt(cx, cy, false);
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
      <canvas ref={overlayRef} aria-hidden="true" className="dsh-invest-world-globe-overlay" />
    </div>
  );
});
