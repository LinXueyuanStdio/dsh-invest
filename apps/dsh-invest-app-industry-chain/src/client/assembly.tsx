import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AmbientLight,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { Boxes, Bot, Cpu, RotateCcw } from 'lucide-react';
import { mechanicalParts, callouts } from './humanoid.ts';
import type { StageProps } from './stage.tsx';
import { pct, tone } from './format.ts';
import type { Product } from '../shared/chains.ts';

import { packageLabels, packageParts } from './package-model.ts';
const robotLabels: Product[] = callouts.flat();
export const labelsFor = (id: string) => (id === 'chip-packaging' ? packageLabels : robotLabels);
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
export function Assembly(props: StageProps & { fallback: () => void }) {
  const { header, sheet, locale, chain } = props;
  const chip = chain.id === 'chip-packaging',
    all = labelsFor(chain.id),
    rows = all.length / 2;
  const zh = locale === 'zh';
  const stage = useRef<HTMLDivElement>(null);
  const current = useRef(props);
  const [target, go] = useState(1);
  const seek = useRef<(n: number, animate: boolean) => void>(() => {});
  const reset = useRef(() => {});
  const wake = useRef(() => {});
  useLayoutEffect(() => {
    current.current = props;
    wake.current();
  }, [props]);
  useEffect(() => {
    const el = stage.current!,
      canvas = el.querySelector('canvas')!;
    const slider = el.querySelector('input')!;
    const labels = Array.from(el.querySelectorAll<HTMLButtonElement>('.ic-part'));
    const guides = Array.from(el.querySelectorAll<SVGPathElement>('path[data-guide]'));
    const controls = el.querySelector<HTMLDivElement>('.ic-assembly-controls')!;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    } catch {
      current.current.fallback();
      return;
    }
    const scene = new Scene(),
      camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    camera.position.z = 70;
    const robot = new Group();
    const key = new DirectionalLight(0xfff5e3, 2.45),
      rim = new DirectionalLight(0x80cbff, 3),
      side = new DirectionalLight(0xcbe4ff, 1.3);
    key.position.set(4, 6, 5);
    rim.position.set(-3, 3, -4);
    side.position.set(-4, 0, 2);
    scene.add(robot, key, rim, side, new AmbientLight(0xd7e6ff, 1.45));
    const pieces = (chip ? packageParts() : mechanicalParts()).map((p) => {
      const mesh = new Mesh(
        p.geo,
        new MeshStandardMaterial({ vertexColors: true, metalness: 0.24, roughness: 0.37 }),
      );
      mesh.name = p.id;
      robot.add(mesh);
      return { ...p, mesh };
    });
    const anchors = all.map((id, i) =>
      pieces.find(
        (p) => p.id === id && (Math.abs(p.center.x) < 0.1 || Math.sign(p.center.x) === (i < rows ? -1 : 1)),
      )!,
    );
    let width = 0,
      height = 0,
      top = 0,
      h = 0,
      frame = 0,
      exploded = 1,
      from = 1,
      to = 1,
      start = 0,
      angle = chip ? -0.52 : -0.26,
      pitch = chip ? 0.48 : 0.075,
      zoom = 1,
      visible = true;
    let drag: { x: number; y: number; angle: number; pitch: number; id: number; moved: boolean } | undefined;
    const screen = new Vector3();
    const draw = (now: number) => {
      frame = 0;
      if (!visible || document.hidden || !width || !height) return;
      const { reduced, active, colors } = current.current;
      const progress = reduced ? 1 : clamp((now - start) / 1350, 0, 1);
      exploded = from + (to - from) * progress * progress * (3 - 2 * progress);
      slider.value = String(Math.round(exploded * 100));
      slider.setAttribute(
        'aria-valuetext',
        Math.round((1 - exploded) * 100) + '% ' + (current.current.locale === 'zh' ? '已装配' : 'assembled'),
      );
      const size = chip
        ? Math.min(h / (6.2 + 6.25 * exploded), (width * 0.56) / (10.5 + exploded * 1.5)) * zoom
        : Math.min(h / (10.65 + 2.55 * exploded), (width * (width < 620 ? 0.56 : 0.62)) / (5.4 + 7.6 * exploded)) *
          zoom;
      camera.zoom = size;
      camera.updateProjectionMatrix();
      robot.position.y = (height / 2 - top - h / 2) / size + 0.1 * exploded;
      robot.rotation.set(pitch, angle, 0, 'YXZ');
      for (const p of pieces) {
        const t = exploded * (1 + (0.5 - p.center.y / 10) * 0.3 * (1 - exploded));
        p.mesh.position.copy(p.center).addScaledVector(p.travel, t);
        const lit = active === p.id;
        p.mesh.material.emissive.set(lit ? (colors.get(p.id) ?? 0x168bff) : 0);
        p.mesh.material.emissiveIntensity = lit ? 0.59 : 0;
      }
      renderer.render(scene, camera);
      const widths = labels.map((label) => label.offsetWidth);
      anchors.forEach((p, i) => {
        const label = labels[i]!,
          path = guides[i]!,
          left = i < rows;
        const row = ((i % rows) + 0.5) / rows;
        const gap = Math.min(
          width * (width < 600 ? 0.294 : 0.31),
          Math.max(width * 0.245, size * (4.9 + 1.8 * exploded)),
        );
        const sideOffset = Math.min(gap, width / 2 - widths[i]! - 5);
        const x = width / 2 + (left ? -sideOffset : sideOffset);
        const y = top + row * h;
        label.style.top = y + 'px';
        label.style.left = x + 'px';
        screen.copy(p.mesh.position).applyMatrix4(robot.matrixWorld).project(camera);
        const endX = ((screen.x + 1) * width) / 2,
          endY = ((1 - screen.y) * height) / 2;
        const inset = x + (left ? 1 : -1) * Math.min(42, gap * 0.28);
        path.setAttribute('d', 'M' + x + ' ' + y + 'H' + inset + 'L' + endX + ' ' + endY);
      });
      if (progress < 1 && from !== to) frame = requestAnimationFrame(draw);
    };
    const invalidate = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    wake.current = invalidate;
    seek.current = (v, animate) => {
      from = animate ? exploded : v;
      to = v;
      start = performance.now();
      go(v);
      invalidate();
    };
    reset.current = () => {
      angle = chip ? -0.52 : -0.26;
      pitch = chip ? 0.48 : 0.075;
      zoom = 1;
      invalidate();
    };
    const measure = () => {
      width = el.clientWidth;
      height = el.clientHeight;
      if (!width || !height) return;
      top = (header.current?.offsetHeight ?? 0) + 5;
      const bottom = sheet.current?.offsetTop ?? height;
      h = Math.max(1, bottom - top - 52);
      el.dataset.compact = String(h < 350 || width < 600);
      el.dataset.short = String(h < 224);
      controls.style.top = bottom - 46 + 'px';
      renderer.setPixelRatio(Math.min(2, devicePixelRatio));
      renderer.setSize(width, height, false);
      Object.assign(camera, { left: -width / 2, right: width / 2, top: height / 2, bottom: -height / 2 });
      invalidate();
    };
    const ro = new ResizeObserver(measure);
    for (const e of [el, sheet.current, header.current]) if (e) ro.observe(e);
    const io = new IntersectionObserver((entries) => {
      visible = !!entries[0]?.isIntersecting;
      invalidate();
    });
    io.observe(el);
    const ray = new Raycaster();
    function hit(e: PointerEvent) {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(
        new Vector2(((e.clientX - r.left) / width) * 2 - 1, 1 - ((e.clientY - r.top) / height) * 2),
        camera,
      );
      return (ray.intersectObjects(robot.children, false)[0]?.object.name ?? null) as Product | null;
    }
    const ac = new AbortController(),
      signal = ac.signal;
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (drag || e.button !== 0) return;
        canvas.setPointerCapture(e.pointerId);
        drag = { x: e.clientX, y: e.clientY, angle, pitch, id: e.pointerId, moved: false };
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (!drag) {
          if (e.pointerType === 'touch' || !(e.movementX || e.movementY)) return;
          const key = hit(e);
          canvas.style.cursor = key ? 'pointer' : 'grab';
          current.current.hover(key);
          return;
        }
        if (drag.id !== e.pointerId) return;
        const dx = e.clientX - drag.x,
          dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        angle = drag.angle + dx * 0.012;
        pitch = clamp(drag.pitch + dy * 0.007, -0.84, 0.84);
        current.current.hover(null);
        invalidate();
      },
      { signal },
    );
    canvas.addEventListener('pointerleave', () => current.current.hover(null), { signal });
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (drag?.id !== e.pointerId) return;
        if (!drag.moved) {
          const key = hit(e);
          if (key) current.current.pick(key);
        }
        drag = undefined;
      },
      { signal },
    );
    canvas.addEventListener(
      'lostpointercapture',
      () => {
        drag = undefined;
      },
      { signal },
    );
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        zoom = clamp(zoom * Math.exp(-e.deltaY * 0.001), 0.6, 2);
        invalidate();
      },
      { signal, passive: false },
    );
    canvas.addEventListener('webglcontextlost', () => current.current.fallback(), { signal });
    document.addEventListener('visibilitychange', invalidate, { signal });
    measure();
    return () => {
      ac.abort();
      ro.disconnect();
      io.disconnect();
      cancelAnimationFrame(frame);
      pieces.forEach((p) => {
        p.geo.dispose();
        p.mesh.material.dispose();
      });
      renderer.dispose();
      wake.current = () => {};
    };
  }, [header, sheet, chip, all, rows]);
  return (
    <div className="ic-stage ic-assembly" ref={stage}>
      <canvas
        aria-label={zh ? '拖动旋转，滚轮缩放，点击部件查看公司' : 'Drag to orbit, scroll to zoom, select a part'}
      />
      <svg className="ic-guides" aria-hidden="true">
        {all.map((id) => (
          <path key={id} data-guide={id} data-active={id === props.active} />
        ))}
      </svg>
      {all.map((id, i) => {
        const n = chain.nodes.find((n) => n.id === id)!;
        return (
          <button
            type="button"
            key={id}
            className="ic-part ic-glass"
            data-node={id}
            data-side={i < rows ? 'left' : 'right'}
            aria-pressed={props.active === id}
            onPointerMove={(e) => {
              if (e.pointerType !== 'touch' && (e.movementX || e.movementY)) props.hover(id);
            }}
            onPointerLeave={() => props.hover(null)}
            onClick={() => props.pick(id)}
          >
            <b>{n.name[locale]}</b>
            <strong style={{ color: props.shares ? props.colors.get(id) : tone(props.changes.get(id)) }}>
              {props.shares ? pct(props.shares.get(id)).replace('+', '') : pct(props.changes.get(id))}
            </strong>
          </button>
        );
      })}
      <div className="ic-assembly-controls ic-glass">
        <button
          type="button"
          aria-pressed={target === 0}
          onClick={() => {
            seek.current(0, true);
            props.pick(chip ? 'chip-cowos' : 'humanoid');
          }}
        >
          {chip ? <Cpu /> : <Bot />}
          {zh ? (chip ? '合封' : '组装整机') : 'Assemble'}
        </button>
        <input
          type="range"
          min={0}
          max={100}
          aria-label={zh ? '拆解程度' : 'Explode'}
          defaultValue={100}
          onChange={(e) => seek.current(+e.target.value / 100, false)}
        />
        <button type="button" aria-pressed={target === 1} onClick={() => seek.current(1, true)}>
          <Boxes />
          {zh ? '拆解' : 'Explode'}
        </button>
        <button type="button" title={zh ? '恢复视角' : 'Reset view'} onClick={() => reset.current()}>
          <RotateCcw />
        </button>
      </div>
    </div>
  );
}
