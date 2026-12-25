import {
  AdditiveBlending, BufferGeometry, DataTexture, DoubleSide, Float32BufferAttribute,
  Mesh, OrthographicCamera, PlaneGeometry, Points, PointsMaterial, RedFormat, RepeatWrapping,
  RingGeometry, Scene, ShaderMaterial, SphereGeometry, WebGLRenderer,
} from 'three';
import { hexRgb, NO_DATA_FILL } from '../color.ts';
import type { GlobeView } from '../projection.ts';
import type { GlobeCanvasProps } from '../components/globe-canvas.tsx';
import { countryAtlas } from './atlas.ts';
import { atmosphere, orbit, surface, vertex } from './shaders.ts';

const DEG = Math.PI / 180;

function starField() {
  const vertices: number[] = [];
  const colors: number[] = [];
  // 固定星位，尺寸变化或恢复上下文时不闪烁。
  let seed = 997;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 2300; i++) {
    vertices.push(random() - .5, random() - .5, 0);
    const lum = .04 + .95 * Math.pow(random(), 6);
    colors.push(lum * .55, lum * .78, lum);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return new Points(geometry, new PointsMaterial({
    size: 1.15, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: .72,
  }));
}

export function createEarth(canvas: HTMLCanvasElement) {
  if (typeof WebGL2RenderingContext === 'undefined') return null;
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!context) return null;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 12);
  camera.position.z = 5;
  const width = Math.min(4096, renderer.capabilities.maxTextureSize);
  const swatches = new Uint8Array(256 * 4);
  const previous = swatches.slice();
  const target = swatches.slice();
  let transitionStart = -Infinity;
  const palette = new DataTexture(swatches, 256, 1);
  const atlas = new DataTexture(new Uint8Array(1), 1, 1, RedFormat);
  atlas.wrapS = RepeatWrapping;
  const uniforms = {
    atlas: { value: atlas }, palette: { value: palette },
    selected: { value: -1 }, focus: { value: -1 },
  };
  // 零经线朝 +Z，北极朝 +Y；与选点反投影共享同一正交视图。
  const earth = new Mesh(new SphereGeometry(1, 192, 128).rotateY(-Math.PI / 2),
    new ShaderMaterial({ vertexShader: vertex, fragmentShader: surface, uniforms }));
  const glow = new Mesh(new PlaneGeometry(3, 3), new ShaderMaterial({
    vertexShader: vertex, fragmentShader: atmosphere, transparent: true,
    depthWrite: false, blending: AdditiveBlending,
  }));
  glow.position.z = -1.5;
  const phase = { value: 0 };
  const path = new Mesh(new RingGeometry(1.14, 1.22, 256), new ShaderMaterial({
    vertexShader: vertex, fragmentShader: orbit, uniforms: { phase },
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
  }));
  path.rotation.set(1.23, 0, .39, 'ZXY');
  const stars = starField();
  stars.position.z = -2;
  scene.add(stars, glow, earth, path);
  let boundaries: GlobeCanvasProps['countries'] | undefined;
  let fills: GlobeCanvasProps['fills'] | undefined;
  const indices = new Map<string, number>();

  return {
    transitioning() { return transitionStart !== -Infinity; },
    resize(w: number, h: number, dpr: number) {
      renderer.setDrawingBufferSize(w, h, dpr);
    },
    render(props: GlobeCanvasProps, view: GlobeView, w: number, h: number, cx: number, cy: number, radius: number, elapsed: number) {
      if (boundaries !== props.countries) {
        boundaries = props.countries;
        indices.clear();
        boundaries.forEach((country, i) => indices.set(country.id, i + 1));
        atlas.image = { data: countryAtlas(boundaries, width), width, height: width / 2 };
        atlas.needsUpdate = true;
        fills = undefined;
      }
      if (fills !== props.fills) {
        previous.set(swatches);
        transitionStart = fills && props.fills.size > 0 ? performance.now() : -Infinity;
        fills = props.fills;
        for (const [id, index] of indices) {
          const fill = fills.get(id);
          target.set([...hexRgb(fill ?? NO_DATA_FILL), fill ? 255 : 0], index * 4);
        }
        swatches.set(target);
        palette.needsUpdate = true;
      }
      if (transitionStart !== -Infinity) {
        const t = props.reducedMotion ? 1 : Math.min(1, (performance.now() - transitionStart) / 200);
        const weight = 1 - (1 - t) ** 3;
        for (let i = 0; i < swatches.length; i++) {
          swatches[i] = Math.round(previous[i]! * (1 - weight) + target[i]! * weight);
        }
        palette.needsUpdate = true;
        if (t === 1) transitionStart = -Infinity;
      }
      uniforms.selected.value = indices.get(props.selectedId ?? '') ?? -1;
      uniforms.focus.value = indices.get(props.hoveredId ?? '') ?? -1;
      const scale = radius * view.zoom;
      camera.left = -cx / scale;
      camera.right = (w - cx) / scale;
      camera.top = cy / scale;
      camera.bottom = (cy - h) / scale;
      camera.updateProjectionMatrix();
      stars.scale.set(w / scale, h / scale, 1);
      stars.position.set((w / 2 - cx) / scale, (cy - h / 2) / scale, -2);
      earth.rotation.set(view.lat * DEG, -view.lon * DEG, 0, 'XYZ');
      phase.value = .44 + elapsed / 28;
      renderer.render(scene, camera);
    },
    dispose() {
      for (const object of [stars, glow, earth, path]) {
        object.geometry.dispose();
        object.material.dispose();
      }
      atlas.dispose();
      palette.dispose();
      renderer.dispose();
    },
  };
}
