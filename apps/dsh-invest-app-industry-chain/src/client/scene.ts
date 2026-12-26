import {
  AmbientLight,
  Color,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
  CubicBezierCurve3,
  CylinderGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  RingGeometry,
  Scene,
  ShaderMaterial,
  TubeGeometry,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
} from 'three';
import { type Chain, type Product, adjacent } from '../shared/chains.ts';
import { product } from './models.ts';

export interface Display {
  active: Product;
  route?: { upstream: Set<Product>; downstream: Set<Product> };
  shares?: Map<Product, number | undefined>;
  colors: Map<Product, string>;
  paused: boolean;
  reduced: boolean;
}
type Point = { x: number; y: number };
export type Frame = { points: Point[]; size: number; vertical: boolean; inline: boolean };
export function framing(chain: Chain, width: number, height: number): Frame {
  const columns = Math.max(...chain.nodes.map((n) => n.x)) + 1;
  const vertical = height > width * 1.04 || width < 610;
  const inline = vertical && height < columns * 46;
  const nx = vertical ? 3 : columns,
    ny = vertical ? columns : 3;
  const size = inline
    ? Math.max(5, Math.min(14, (height / columns) * 0.36))
    : Math.max(6, Math.min(76, (width - 18) / (nx * 2.9), (height - ny * 22) / (ny * 2.75)));
  const dx = Math.max(1, width - Math.max(Math.min(130, width * 0.32), size * 3.05));
  const dy = Math.max(1, height - size * 2.5 - (size < 23 ? 49 : 59));
  return {
    size,
    vertical,
    inline,
    points: chain.nodes.map((n) => ({
      x: inline
        ? (width * (n.y + 0.5)) / 3 - width * 0.5 - Math.min(36, width * 0.083)
        : ((vertical ? n.y / 2 : n.x / (columns - 1)) - 0.5) * dx,
      y: inline
        ? (0.5 - (n.x + 0.5) / columns) * height
        : (0.5 - (vertical ? n.x / (columns - 1) : n.y / 2)) * dy + (size < 23 ? 8 : 13) - size * 0.4,
    })),
  };
}
const glow = 0x54d7ff;
function rail(color: number) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { t: { value: 0 }, alpha: { value: 1 }, tint: { value: new Color(color) } },
    vertexShader: `
      varying vec2 vUv;
      void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader: `
      uniform float t, alpha;
      uniform vec3 tint;
      varying vec2 vUv;
      void main(){
        float trail = pow(1.-fract(t-vUv.x*2.),5.);
        float dash = smoothstep(.70,.77,fract(vUv.x*22.-t*2.));
        gl_FragColor=vec4(tint+trail*.48,alpha*(.47+.15*dash+.38*trail));
        #include <colorspace_fragment>
      }
    `,
  });
}

export function buildGraph(canvas: HTMLCanvasElement, chain: Chain) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 5000);
  camera.position.z = 2400;
  const key = new DirectionalLight(0xfff4e3, 2.42);
  key.position.set(4, 8, 4);
  const rim = new DirectionalLight(0x91dfff, 2.8);
  rim.position.set(-6, 2, -3);
  const world = new Group();
  scene.add(world, key, rim, new AmbientLight(0xc2d6ff, 1.68));
  const deck = new CylinderGeometry(1, 0.94, 0.16, 12);
  const stripe = new CylinderGeometry(0.965, 0.965, 0.067, 12);
  const ring = new RingGeometry(1.04, 1.067, 64).rotateX(-Math.PI / 2);
  const plate = new MeshStandardMaterial({ color: 0x293f60, metalness: 0.24, roughness: 0.42 });
  const surface = new MeshStandardMaterial({ color: 0x486792, metalness: 0.33, roughness: 0.44 });
  const floor = new PlaneGeometry(3.55, 3.55).rotateX(-Math.PI / 2);
  const stations = chain.nodes.map((node) => {
    const root = new Group();
    const tint = new MeshBasicMaterial({ color: glow });
    const halo = new MeshBasicMaterial({ color: glow, transparent: true, opacity: 0.6, side: 2 });
    const aura = new Mesh(
      floor,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { tint: { value: tint.color }, power: { value: 0 } },
        vertexShader: `varying vec2 coord;
        void main(){coord=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `
        varying vec2 coord;
        uniform vec3 tint;
        uniform float power;
        void main(){
          float d=length(coord)*3.55;
          float shadow=.40*(1.-smoothstep(.7,1.49,d));
          float rim=exp(-abs(d-1.)*5.);
          gl_FragColor=vec4(mix(vec3(.014,.034,.08),tint,rim),shadow+rim*(.38+power*.55));
          #include <colorspace_fragment>
        }`,
      }),
    );
    aura.position.y = -0.11;
    const base = new Mesh(deck, plate),
      edge = new Mesh(stripe, tint),
      cap = new Mesh(deck, surface);
    edge.position.y = 0.104;
    cap.position.y = 0.185;
    cap.scale.set(0.98, 0.54, 0.98);
    const orbit = new Mesh(ring, halo);
    const meter = new Mesh(new RingGeometry(1.12, 1.22, 100).rotateX(-Math.PI / 2), tint);
    meter.rotation.y = -Math.PI / 2;
    const item = new Mesh(
      product(node.model, node.id),
      new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.18 }),
    );
    item.position.y = 0.25;
    root.add(meter, aura, base, edge, cap, orbit, item);
    root.rotation.x = 0.57;
    world.add(root);
    return { node, root, item, tint, halo, orbit, aura, meter, progress: 0, weight: 0 };
  });
  const arrow = new ShapeGeometry(
    new Shape().moveTo(0.95, 0).lineTo(-0.58, 0.77).lineTo(-0.22, 0).lineTo(-0.58, -0.77).closePath(),
  );
  const lines = chain.nodes.flatMap((node) =>
    node.inputs.map((id) => {
      const from = stations.find((s) => s.node.id === id)!;
      const to = stations.find((s) => s.node === node)!;
      const mat = rail(glow);
      const curve = new CubicBezierCurve3();
      const tube = new Mesh<BufferGeometry, ShaderMaterial>(undefined, mat);
      const casing = new Mesh<BufferGeometry, MeshBasicMaterial>(
        undefined,
        new MeshBasicMaterial({ color: 0x3474bc, transparent: true, opacity: 0.15, depthWrite: false }),
      );
      const parcel = new Mesh(from.item.geometry, from.item.material);
      const pointer = new Mesh(arrow, new MeshBasicMaterial({ color: 0x2da4e9 }));
      world.add(tube, casing, parcel, pointer);
      return { from, to, mat, curve, tube, casing, parcel, pointer };
    }),
  );
  let viewport = '';
  function resize(width: number, height: number, f: Frame) {
    const key = [width, height, window.devicePixelRatio].join('/');
    if (key !== viewport) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
      renderer.setSize(width, height, false);
      viewport = key;
    }
    Object.assign(camera, { left: -width / 2, right: width / 2, top: height / 2, bottom: -height / 2 });
    camera.updateProjectionMatrix();
    stations.forEach((s, i) => {
      const p = f.points[i]!;
      s.root.position.set(p.x, p.y, -p.y * 0.35);
      s.root.scale.setScalar(f.size);
    });
    for (const { from, to, curve, tube, casing, pointer } of lines) {
      const a = from.root.position,
        b = to.root.position;
      curve.v0.copy(a);
      curve.v3.copy(b);
      curve.v1.lerpVectors(a, b, 0.45);
      curve.v2.lerpVectors(a, b, 0.55);
      const axis = f.vertical ? 'x' : 'y';
      curve.v1[axis] = a[axis];
      curve.v2[axis] = b[axis];
      // Bend long links away from intermediate station decks.
      if (Math.abs(from.node.x - to.node.x) > 1 && from.node.y === to.node.y) {
        const detour = (from.node.y === 0 ? -1 : 1) * f.size * 1.92;
        curve.v1[axis] += detour;
        curve.v2[axis] += detour;
      }
      curve.v1.y += f.size * 0.32;
      curve.v2.y += f.size * 0.32;
      curve.v1.z += f.size * 0.4;
      curve.v2.z += f.size * 0.4;
      curve.updateArcLengths();
      curve.getPointAt(0.58, pointer.position);
      pointer.position.z += 9;
      const tangent = curve.getTangentAt(0.58);
      pointer.rotation.z = Math.atan2(tangent.y, tangent.x);
      pointer.scale.setScalar(Math.max(4, f.size * 0.14));
      for (const pipe of [tube, casing]) {
        pipe.geometry.dispose();
        pipe.geometry = new TubeGeometry(
          curve,
          50,
          Math.max(1.25, f.size * 0.032) * (pipe === tube ? 1 : 3.3),
          8,
          false,
        );
      }
    }
  }
  let last: Display | undefined;
  function render(
    opts: Display,
    frame: Frame,
    time: number,
    ease: number,
    zoom: number,
    x: number,
    y: number,
    yaw: number,
  ) {
    world.position.set(x, y, 0);
    world.scale.setScalar(zoom);
    const active = stations.find((s) => s.node.id === opts.active)!;
    if (last !== opts) {
      const route = opts.route;
      const connected = adjacent(chain, active.node);
      for (const s of stations) {
        const hot = active === s;
        s.tint.color.set(opts.colors.get(s.node.id) ?? glow);
        s.halo.color.copy(s.tint.color);
        s.halo.opacity = hot ? 1 : connected.includes(s.node) ? 0.63 : 0.23;
        s.item.material.emissive.set(hot ? 0x163853 : 0x000000);
      }
      for (const line of lines) {
        const input =
          route?.upstream.has(line.from.node.id) && (line.to === active || route.upstream.has(line.to.node.id));
        const output =
          route?.downstream.has(line.to.node.id) &&
          (line.from === active || route.downstream.has(line.from.node.id));
        const on = route ? input || output : line.from === active || line.to === active;
        line.pointer.visible = !route || !!on;
        line.pointer.material.color.set(output ? 0xeb9b38 : 0x2da4e9);
        line.mat.uniforms.alpha!.value = on ? 1 : route ? 0.045 : 0.36;
        line.mat.uniforms.tint!.value.set(output ? 0xffa236 : on ? 0x08bafa : 0x6395cf);
        line.casing.material.opacity = on ? 0.28 : route ? 0 : 0.055;
      }
      last = opts;
    }
    for (const s of stations) {
      s.weight += ((s === active ? 1 : 0) - s.weight) * ease;
      const share = opts.shares?.get(s.node.id);
      s.progress += ((share ?? 0) - s.progress) * ease;
      s.meter.visible = share !== undefined;
      s.meter.geometry.setDrawRange(0, Math.round(s.progress) * 6);
      s.aura.material.uniforms.power!.value = s.weight;
      s.item.position.y = 0.257 + s.weight * (0.105 + 0.043 * Math.sin(time * 2.6));
      s.item.rotation.y = yaw - 0.51 + Math.sin(time * 0.58) * 0.13;
      s.orbit.scale.setScalar(1 + s.weight * (0.09 + 0.04 * Math.sin(time * 2.6)));
      s.root.scale.setScalar(frame.size * (1 + 0.1 * s.weight));
    }
    lines.forEach((line, i) => {
      const phase = (time * 0.225 + i * 0.37) % 1;
      line.mat.uniforms.t!.value = phase * 2;
      const { parcel, curve } = line;
      curve.getPointAt(phase, parcel.position);
      parcel.position.z += frame.size * 0.3;
      parcel.rotation.set(0.56, time * 1.3, 0);
      const fade = Math.min(1, phase * 6, (1 - phase) * 6);
      parcel.scale.setScalar(frame.size * 0.21 * fade);
      parcel.visible = line.pointer.visible && fade > 0.2;
    });
    renderer.render(scene, camera);
  }
  function dispose() {
    const assets = new Set<Material | BufferGeometry>();
    scene.traverse((obj) => {
      if (obj instanceof Mesh) {
        assets.add(obj.geometry);
        assets.add(obj.material);
      }
    });
    assets.forEach((o) => o.dispose());
    renderer.dispose();
  }
  return { resize, render, dispose };
}
