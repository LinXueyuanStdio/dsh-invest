import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { LocateFixed, Minus, Plus } from 'lucide-react';
import { buildGraph, framing, type Display } from './scene.ts';
import type { Chain, Language, Product } from '../shared/chains.ts';
import { pct } from './format.ts';

export interface StageProps extends Display {
  chain: Chain;
  locale: Language;
  changes: Map<Product, number | undefined>;
  hover: (id: Product | null) => void;
  pick: (id: Product) => void;
  header: RefObject<HTMLDivElement | null>;
  sheet: RefObject<HTMLElement | null>;
}
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
const home = () => ({ zoom: 1, x: 0, y: 0, yaw: 0 });

export function Stage(props: StageProps) {
  const { chain, header, sheet, locale, changes, active, hover, pick } = props;
  const zh = locale === 'zh';
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const display = useRef(props);

  const invalidate = useRef(() => {});
  const [fallback, setFallback] = useState(false);
  const [context, setContext] = useState(0);
  useLayoutEffect(() => {
    display.current = props;
    invalidate.current();
  }, [props]);
  // 同级 HUD 和底板的 ref 要到整个树的 layout 阶段结束后才齐备。
  // 在此之前订阅会漏掉首次挂载的两个观察目标，直到下一次换主题才恢复。
  useEffect(() => {
    const stage = root.current!,
      el = canvas.current!;
    const anchors = Array.from(stage.querySelectorAll<HTMLButtonElement>('.ic-anchor'));
    const toolbar = stage.querySelector<HTMLElement>('.ic-zoom')!;
    const pointers = new Map<number, { x: number; y: number }>();
    const target = home();
    const current = home();
    let graph: ReturnType<typeof buildGraph> | undefined;
    try {
      if (
        typeof WebGL2RenderingContext !== 'undefined' &&
        el.getContext('webgl2', { alpha: true, antialias: true })
      )
        graph = buildGraph(el, chain);
    } catch {
      /* 保留可操作的关系图 */
    }
    setFallback(!graph);
    let width = 0,
      height = 0,
      offset = 0,
      top = 0,
      usable = 0,
      time = 0,
      anim = 0,
      prior = 0,
      settling = 0,
      visible = true;
    let frame = framing(chain, 1, 1);
    let positioned = false;
    const draw = (now: number) => {
      anim = 0;
      if (!visible || document.hidden || width === 0 || height === 0) return;
      const opts = display.current;
      const dt = Math.min(0.06, (now - prior) / 1000);
      prior = now;
      const ease = opts.reduced ? 1 : 1 - Math.exp(-dt * 14);
      if (!opts.paused && !opts.reduced) time += dt;
      for (const key of ['x', 'y', 'zoom', 'yaw'] as const) current[key] += (target[key] - current[key]) * ease;
      const { zoom, x, y, yaw } = current;
      const moving =
        Math.abs(zoom - target.zoom) > 0.0001 || Math.abs(x - target.x) + Math.abs(y - target.y) > 0.01;
      const centerY = height / 2 - offset + y;
      graph?.render(opts, frame, time, ease, zoom, x, centerY, yaw);
      if (!positioned || moving)
        anchors.forEach((a, i) => {
          const p = frame.points[i]!;
          const left = width / 2 + x + p.x * zoom;
          const base = offset - y - p.y * zoom;
          const size = frame.size * zoom;

          const pos = 'translate3d(' + left + 'px,' + base + 'px,0)';
          if (a.style.transform !== pos) a.style.transform = pos;
          a.style.setProperty('--r', size + 'px');
          a.dataset.small = String(size < 26);
          a.style.visibility =
            base < top - 10 || base > top + usable + 10 || left < 0 || left > width ? 'hidden' : '';
        });
      positioned = !moving;
      if ((graph && !opts.paused && !opts.reduced) || (!opts.reduced && now < settling))
        anim = requestAnimationFrame(draw);
    };
    const wake = () => {
      positioned = false;
      settling = performance.now() + 550;
      if (!anim) anim = requestAnimationFrame(draw);
    };
    invalidate.current = wake;
    const measure = () => {
      width = stage.clientWidth;
      height = stage.clientHeight;
      top = (header.current?.offsetHeight ?? 0) + (width < 960 ? 25 : 0);
      usable = Math.max(1, (sheet.current?.offsetTop ?? height) - top - 6);
      offset = top + usable / 2;
      frame = framing(chain, width, usable);
      stage.dataset.inline = String(frame.inline);
      stage.dataset.tight = String(frame.size < 26);
      stage.dataset.tiny = String(width < 520 && frame.size < 26);
      toolbar.style.top = (width < 960 ? top - 24 : Math.max(6, Math.min(24, width * 0.0165))) + 'px';
      if (width && height) graph?.resize(width, height, frame);
      if (!graph) {
        const svg = stage.querySelector('svg.ic-relations');
        let i = 0;
        chain.nodes.forEach((n, j) =>
          n.inputs.forEach((id) => {
            const a = frame.points[chain.nodes.findIndex((p) => p.id === id)]!,
              b = frame.points[j]!;
            const path = svg?.children[i++];
            path?.setAttribute(
              'd',
              'M' + (a.x + width / 2) + ' ' + (offset - a.y) + ' L' + (b.x + width / 2) + ' ' + (offset - b.y),
            );
          }),
        );
      }
      wake();
    };
    const observer = new ResizeObserver(measure);
    for (const element of [stage, header.current, sheet.current]) if (element) observer.observe(element);
    const io =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver((entries) => {
            visible = !!entries[0]?.isIntersecting;
            wake();
          });
    io?.observe(stage);
    function adjust() {
      target.x = clamp(target.x, -width * (target.zoom - 0.85) * 0.5, width * (target.zoom - 0.85) * 0.5);
      target.y = clamp(target.y, -usable * (target.zoom - 0.85) * 0.5, usable * (target.zoom - 0.85) * 0.5);
      wake();
    }
    function zoomBy(factor: number) {
      target.zoom = clamp(target.zoom * factor, 0.9, 2.75);
      if (target.zoom <= 1) {
        target.x = 0;
        target.y = 0;
      }
      adjust();
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * 0.0016));
    };
    function down(e: PointerEvent) {
      if (e.button !== 0 || (e.target as Element).closest('button')) return;
      stage.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    function move(e: PointerEvent) {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const peer = Array.from(pointers.values()).find((v) => v !== p);
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y;
      if (peer) {
        const d = Math.hypot(peer.x - p.x, peer.y - p.y);
        if (d > 0) zoomBy(Math.hypot(peer.x - e.clientX, peer.y - e.clientY) / d);
      } else {
        if (target.zoom > 1) {
          target.x += dx;
          target.y -= dy;
        } else target.yaw += dx * 0.012;
        adjust();
      }
      p.x = e.clientX;
      p.y = e.clientY;
    }
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === '+' || e.key === '=') zoomBy(1.2);
      else if (e.key === '-') zoomBy(1 / 1.2);
      else if (e.key === '0') {
        Object.assign(target, home());
        wake();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        target.yaw += e.key === 'ArrowLeft' ? -0.35 : 0.35;
        wake();
      } else return;
      e.preventDefault();
    };
    const click = (e: MouseEvent) => {
      const z = (e.target as Element).closest('button')?.dataset.zoom;
      if (z === 'reset') {
        Object.assign(target, home());
        wake();
      } else if (z) zoomBy(Number(z));
    };
    function lost(e: Event) {
      e.preventDefault();
      graph?.dispose();
      graph = undefined;
      setFallback(true);
      measure();
    }
    const restored = () => setContext((i) => i + 1);
    const controller = new AbortController(),
      signal = controller.signal;
    if (graph) {
      stage.addEventListener('wheel', wheel, { passive: false, signal });
      stage.addEventListener('pointerdown', down, { signal });
      stage.addEventListener('pointermove', move, { signal });
      stage.addEventListener('keydown', keys, { signal });
      toolbar.addEventListener('click', click, { signal });
      stage.addEventListener('pointerup', up, { signal });
      stage.addEventListener('pointercancel', up, { signal });
      stage.addEventListener('lostpointercapture', up, { signal });
      el.addEventListener('webglcontextlost', lost, { signal });
      el.addEventListener('webglcontextrestored', restored, { signal });
    }
    document.addEventListener('visibilitychange', wake, { signal });
    measure();
    return () => {
      observer.disconnect();
      io?.disconnect();
      controller.abort();
      cancelAnimationFrame(anim);
      graph?.dispose();
      invalidate.current = () => {};
    };
  }, [chain, context, header, sheet]);
  return (
    <div
      className="ic-stage"
      ref={root}
      data-fallback={fallback}
      tabIndex={0}
      aria-label={
        zh
          ? '拖动旋转产品，滚轮缩放，放大后拖动平移。左右键旋转，0 复位。'
          : 'Drag to rotate, scroll to zoom, drag to pan when enlarged. Arrow keys rotate. 0 resets.'
      }
    >
      <canvas ref={canvas} aria-hidden="true" />
      <svg aria-hidden="true" className="ic-relations">
        {chain.nodes.flatMap((n) => n.inputs.map((id) => <path key={id + n.id} />))}
      </svg>
      {chain.nodes.map((n) => (
        <button
          type="button"
          className="ic-anchor"
          key={n.id}
          data-node={n.id}
          title={n.name[locale]}
          data-path={
            props.route && active !== n.id
              ? props.route.upstream.has(n.id)
                ? 'up'
                : props.route.downstream.has(n.id)
                  ? 'down'
                  : 'off'
              : undefined
          }
          data-hot={active === n.id}
          aria-pressed={props.active === n.id}
          onClick={() => pick(n.id)}
          onFocus={(e) => {
            if (e.currentTarget.matches(':focus-visible')) hover(n.id);
          }}
          onBlur={() => hover(null)}
          onPointerMove={(e) => {
            if (e.pointerType !== 'touch' && (e.movementX || e.movementY)) hover(n.id);
          }}
          onPointerLeave={() => hover(null)}
        >
          <span className="ic-tag">
            <b>{n.name[locale]}</b>
            <strong
              style={{
                color: props.colors.has(n.id)
                  ? 'color-mix(in srgb, ' + props.colors.get(n.id) + ' 75%, var(--ic-text))'
                  : undefined,
              }}
            >
              {props.shares ? pct(props.shares.get(n.id)).replace('+', '') : pct(changes.get(n.id))}
            </strong>
          </span>
        </button>
      ))}
      <div className="ic-zoom ic-glass">
        <button type="button" title={zh ? '放大' : 'Zoom in'} data-zoom="1.22">
          <Plus />
        </button>
        <button type="button" title={zh ? '恢复视角' : 'Reset view'} data-zoom="reset">
          <LocateFixed />
        </button>
        <button type="button" title={zh ? '缩小' : 'Zoom out'} data-zoom="0.82">
          <Minus />
        </button>
      </div>
    </div>
  );
}
