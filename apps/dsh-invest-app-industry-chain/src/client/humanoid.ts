import {
  Quaternion,
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Product } from '../shared/chains.ts';

// Assembly coordinates are in a common rest pose. Splitting by functional part keeps picking,
// graph miniatures and the assembled silhouette identical. x = 0 is the sagittal plane.
export const callouts = [
  ['vision', 'compute', 'battery', 'motor', 'reducer', 'hand', 'linear', 'force'],
  ['frameBody', 'imu', 'driver', 'rotary', 'control', 'bearing', 'screw', 'encoder'],
] as const satisfies readonly (readonly Product[])[];
export interface Component {
  id: Product;
  geo: BufferGeometry;
  center: Vector3;
  travel: Vector3;
}
const white = 0xe3f1ff,
  pearl = 0xb2c9de,
  steel = 0x698aab,
  ink = 0x112337,
  black = 0x061121,
  cyan = 0x28e9ff,
  blue = 0x206ee4,
  orange = 0xff9036,
  brass = 0xffc369;
const half = Math.PI / 2;
export function mechanicalParts(only?: Product) {
  const kit: Component[] = [];
  function build(id: Product, travel: number[], draw: () => void) {
    if (only && only !== id) return;
    draw();
    const geo = mergeGeometries(parts);
    parts.forEach((g) => g.dispose());
    parts.length = 0;
    geo.computeBoundingBox();
    const center = geo.boundingBox!.getCenter(new Vector3());
    geo.translate(-center.x, -center.y, -center.z);
    kit.push({ id, geo, center, travel: new Vector3().fromArray(travel) });
  }
  const parts: BufferGeometry[] = [];
  function add(g: BufferGeometry, c: number, x: number, y: number, z: number, rz = 0, rx = 0, ry = 0) {
    const a = g.index ? g.toNonIndexed() : g;
    a.deleteAttribute('uv');
    const tint = new Color(c),
      arr = new Float32Array(a.attributes.position!.count * 3);
    for (let i = 0; i < arr.length; i += 3) tint.toArray(arr, i);
    a.setAttribute('color', new Float32BufferAttribute(arr, 3));
    a.applyQuaternion(new Quaternion().setFromEuler(new Euler(rx, ry, rz)));
    parts.push(a.translate(x, y, z));
    if (a !== g) g.dispose();
  }
  function block(
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
    rz = 0,
    rx = 0,
  ) {
    add(r ? new RoundedBoxGeometry(w, h, d, 2, r) : new BoxGeometry(w, h, d), c, x, y, z, rz, rx);
  }
  function shaft(c: number, x: number, y: number, z: number, r: number, h: number, rz = 0, rx = 0, top = r) {
    add(new CylinderGeometry(top, r, h, 24), c, x, y, z, rz, rx);
  }
  function ball(c: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    add(new SphereGeometry(1, 22, 14).scale(w, h, d), c, x, y, z);
  }
  function ring(c: number, x: number, y: number, z: number, r: number, t: number, ry = 0, rx = 0) {
    add(new TorusGeometry(r, t, 7, 32), c, x, y, z, 0, rx, ry);
  }
  // Helmet, neck, open central chassis, pelvis.
  build('frameBody', [0, 0.28, -0.52], () => {
    block(white, 0, 4.11, -0.05, 1.15, 1.28, 1.02, 0.4);
    block(ink, 0, 3.96, 0.25, 1.1, 0.74, 0.7, 0.29);
    block(pearl, 0, 3.61, 0.25, 0.68, 0.33, 0.51, 0.15);
    shaft(steel, 0, 3.37, 0, 0.27, 0.51);
    for (let j = 0; j < 3; j++) shaft(ink, 0, 3.16 + j * 0.105, 0, 0.32, 0.06);
    block(ink, 0, 2.35, -0.08, 1.75, 1.55, 0.9, 0.29);
    block(pearl, 0, 2.72, -0.34, 2.13, 0.82, 0.61, 0.24);
    shaft(ink, 0, 1.19, 0, 0.52, 1.13, 0, 0, 0.72);
    for (let i = 0; i < 5; i++) shaft(i === 1 ? blue : steel, 0, 0.74 + i * 0.16, 0, 0.57 + i * 0.026, 0.07);
    block(ink, 0, 0.24, 0, 1.62, 0.76, 0.94, 0.27);
    block(white, 0, 0.31, 0.26, 1.44, 0.54, 0.62, 0.18);
    block(ink, 0, 0.29, 0.58, 0.58, 0.22, 0.04, 0.015);
    block(cyan, 0, 0.29, 0.61, 0.28, 0.05, 0.03);
    for (const s of [-1, 1]) {
      shaft(steel, s * 0.55, 4, 0, 0.25, 0.16, half);
      shaft(ink, s * 0.65, 4, 0, 0.18, 0.06, half);
      shaft(cyan, s * 0.685, 4, 0, 0.104, 0.02, half);
      block(white, s * 0.82, 2.08, 0.02, 0.38, 1.2, 0.88, 0.16, -s * 0.28);
      block(white, s * 0.73, 0.28, 0, 0.43, 0.71, 0.91, 0.18, s * 0.25);
    }
  });
  build('vision', [-1.45, 1.04, 1.1], () => {
    block(black, 0, 4.08, 0.53, 1.12, 0.57, 0.39, 0.19);
    for (const s of [-1, 1]) {
      block(cyan, s * 0.255, 4.13, 0.731, 0.28, 0.064, 0.04, 0.02, s * 0.12);
      shaft(steel, s * 0.42, 3.98, 0.71, 0.052, 0.04, 0, half);
    }
    block(blue, 0, 3.975, 0.736, 0.15, 0.042, 0.03);
  });
  build('imu', [1.63, 1.4, 0.45], () => {
    block(steel, 0, 3.37, 0.25, 0.45, 0.25, 0.18, 0.04);
    block(orange, 0, 3.37, 0.36, 0.23, 0.13, 0.06);
  });
  build('compute', [-3.56, 2.08, 1.15], () => {
    block(0x0b6766, 0, 2.54, 0.421, 1.3, 0.86, 0.12, 0.05);
    block(black, 0, 2.54, 0.5, 0.61, 0.65, 0.08);
    block(steel, 0, 2.54, 0.56, 0.46, 0.46, 0.05);
    for (const s of [-1, 1])
      for (let i = 0; i < 4; i++) {
        block(ink, s * 0.48, 2.26 + i * 0.18, 0.5, 0.21, 0.12, 0.05);
        block(brass, s * 0.345, 2.26 + i * 0.18, 0.5, 0.04, 0.1, 0.05);
      }
  });
  build('control', [5.3, -1.15, 1.48], () => {
    block(white, 0, 2.56, 0.56, 1.99, 0.97, 0.43, 0.2);
    block(white, 0, 2.15, 0.51, 1.45, 0.66, 0.45, 0.16);
    block(ink, 0, 2.56, 0.768, 0.96, 0.26, 0.077, 0.034);
    block(cyan, 0, 2.56, 0.817, 0.53, 0.052, 0.026);
    for (const s of [-1, 1]) {
      block(steel, s * 0.67, 2.25, 0.73, 0.5, 0.064, 0.043, 0.019, s * 0.5);
      for (let j = 0; j < 3; j++)
        block(ink, s * (0.58 - j * 0.04), 2.04 - j * 0.092, 0.743, 0.2, 0.044, 0.025, 0.006, s * 0.22);
    }
  });
  build('battery', [-5.34, 1.1, 0.04], () => {
    block(ink, 0, 1.62, -0.44, 1.25, 1.51, 0.43, 0.1);
    for (let j = -2; j <= 2; j++) {
      shaft(blue, j * 0.225, 1.63, -0.72, 0.109, 1.2);
      shaft(brass, j * 0.225, 2.26, -0.72, 0.08, 0.08);
      shaft(cyan, j * 0.225, 1.18, -0.72, 0.113, 0.1);
    }
  });
  build('driver', [5, 1.23, 0.9], () => {
    block(ink, 0, 1.54, 0.51, 1.19, 0.61, 0.26, 0.08);
    for (let j = -4; j <= 4; j++) block(steel, j * 0.12, 1.55, 0.656, 0.043, 0.39, 0.094);
    block(orange, 0, 1.26, 0.64, 0.62, 0.061, 0.05);
  });
  for (const s of [-1, 1]) {
    build('motor', [s * 0.71, 0.38, 0.05], () => {
      shaft(ink, s * 1.17, 2.59, 0, 0.315, 0.62, half);
      for (let i = 0; i < 7; i++)
        shaft(i === 0 || i === 6 ? steel : orange, s * (0.93 + i * 0.071), 2.59, 0, 0.4, 0.053, half);
      shaft(brass, s * 1.48, 2.59, 0, 0.17, 0.34, half);
    });
    build('rotary', [s * 1.73, 0.53, -0.16], () => {
      ball(ink, s * 1.51, 2.57, 0, 0.45, 0.47, 0.46);
      block(white, s * 1.53, 2.67, 0, 0.75, 0.84, 1.01, 0.29, -s * 0.24);
      shaft(steel, s * 1.87, 2.57, 0, 0.335, 0.1, half);
      shaft(ink, s * 1.94, 2.57, 0, 0.25, 0.07, half);
      ring(cyan, s * 1.99, 2.57, 0, 0.2, 0.023, half);
      block(ink, s * 1.63, 1.85, 0, 0.57, 1.09, 0.59, 0.18, s * 0.16);
      block(pearl, s * 1.67, 1.86, 0.06, 0.65, 0.85, 0.72, 0.18, s * 0.16);
      block(blue, s * 1.72, 1.57, 0.43, 0.31, 0.059, 0.031, 0, s * 0.16);
    });
    build('reducer', [s * 1.84, -0.08, 0.1], () => {
      shaft(steel, s * 1.77, 1.13, 0, 0.32, 0.65, half);
      ring(orange, s * 1.77, 1.13, 0, 0.328, 0.03, half);
      shaft(steel, s * 2.09, 1.13, 0, 0.32, 0.13, half);
      shaft(black, s * 2.17, 1.13, 0, 0.217, 0.03, half);
      ring(orange, s * 2.19, 1.13, 0, 0.18, 0.026, half);
      for (let j = 0; j < 12; j++) {
        const a = (j * Math.PI) / 6;
        shaft(ink, s * 2.16, 1.13 + 0.27 * Math.sin(a), 0.27 * Math.cos(a), 0.025, 0.04, half);
      }
    });
    build('frameBody', [s * 0.93, -0.36, 0], () => {
      block(ink, s * 1.85, 0.44, 0.15, 0.5, 1.19, 0.51, 0.15, s * 0.14, -0.22);
      block(white, s * 1.87, 0.45, 0.2, 0.68, 1.03, 0.76, 0.21, s * 0.14, -0.22);
      block(steel, s * 1.9, 0.43, 0.59, 0.25, 0.53, 0.052, 0.024, s * 0.14, -0.22);
      shaft(ink, s * 1.93, -0.156, 0.31, 0.25, 0.34, s * 0.14);
    });
    build('hand', [s * 2.35, -0.92, 0.62], () => {
      block(white, s * 1.96, -0.49, 0.39, 0.5, 0.56, 0.45, 0.13, s * 0.12);
      block(ink, s * 1.96, -0.7, 0.44, 0.54, 0.23, 0.43, 0.073);
      for (let j = 0; j < 4; j++)
        for (let k = 0; k < 3; k++) {
          const h = j === 3 ? 0.107 : 0.136;
          block(
            k === 1 ? pearl : ink,
            s * (1.76 + j * 0.136 - k * k * 0.012),
            -0.858 - k * h,
            0.48 + k * k * 0.04,
            0.112,
            h - 0.008,
            0.16,
            0.036,
            s * 0.06,
            -k * 0.25,
          );
        }
      for (let j = 0; j < 2; j++)
        block(
          j ? ink : pearl,
          s * (1.68 - j * 0.108),
          -0.51 - j * 0.19,
          0.49 + j * 0.065,
          0.169,
          0.244,
          0.18,
          0.046,
          -s * 0.55,
        );
    });
    build('bearing', [s * 1.16, -0.35, -0.16], () => {
      shaft(steel, s * 0.61, -0.14, 0, 0.343, 0.756, half);
      for (let j = 0; j < 2; j++)
        ring(j ? pearl : steel, s * (0.98 + j * 0.02), -0.14, 0, 0.32 - j * 0.123, 0.058, half);
      for (let j = 0; j < 10; j++)
        ball(
          brass,
          s * 1.01,
          -0.14 + 0.256 * Math.sin(j * 0.628),
          0.256 * Math.cos(j * 0.628),
          0.047,
          0.047,
          0.047,
        );
    });
    build('linear', [s * 0.88, -0.8, 0.32], () => {
      const x = s * 0.69;
      shaft(steel, x, -1.33, 0, 0.27, 1.92, s * 0.09);
      shaft(white, x, -1.08, 0, 0.336, 1.37, s * 0.09, 0, 0.455);
      block(pearl, x, -0.99, 0.286, 0.526, 1.1, 0.3, 0.14, s * 0.09);
      shaft(black, x, -1.89, 0, 0.297, 0.22);
      for (let j = 0; j < 4; j++) shaft(j === 0 ? orange : steel, x, -1.77 - j * 0.079, 0, 0.308, 0.039);
      shaft(ink, s * 0.74, -2.31, 0, 0.38, 0.66, half);
      block(white, s * 0.74, -2.31, 0.29, 0.56, 0.54, 0.29, 0.135);
    });
    build('screw', [s * 2.01, -0.54, 0.34], () => {
      shaft(steel, s * 0.81, -3.47, 0.04, 0.155, 1.86, s * 0.05);
      for (let j = 0; j < 16; j++)
        shaft(pearl, s * (0.777 + j * 0.005), -2.68 - j * 0.085, 0.04, 0.181, 0.037, 0.15);
      shaft(orange, s * 0.81, -3.43, 0.04, 0.229, 0.391);
    });
    build('encoder', [s * 0.55, -0.81, -0.5], () => {
      const x = s * 0.81;
      shaft(ink, x, -3.3, -0.09, 0.226, 1.66, 0, 0, 0.34);
      block(white, x, -3.41, 0.19, 0.58, 1.57, 0.445, 0.14, s * 0.045);
      block(steel, x, -3.41, 0.424, 0.153, 1.08, 0.034, 0.01, s * 0.045);
      block(cyan, x, -3.13, 0.449, 0.076, 0.29, 0.018);
      shaft(ink, x, -4.33, 0, 0.29, 0.57, half);
      shaft(steel, s * 1.09, -4.33, 0, 0.21, 0.062, half);
      ring(blue, s * 1.13, -4.33, 0, 0.13, 0.028, half);
    });
    build('force', [s * 0.53, -1.22, 0.62], () => {
      block(white, s * 0.83, -4.63, 0.21, 0.76, 0.455, 1.36, 0.156);
      block(ink, s * 0.83, -4.855, 0.21, 0.81, 0.19, 1.43, 0.07);
      block(blue, s * 0.83, -4.796, 0.928, 0.53, 0.057, 0.02);
      for (let j = 0; j < 4; j++) block(orange, s * 0.83, -4.965, -0.3 + j * 0.34, 0.64, 0.054, 0.19);
    });
  }
  return kit;
}

export function miniature(id: Product) {
  const parts = mechanicalParts(id === 'humanoid' ? undefined : id);
  if (!parts.length) return;
  // Duplicate left/right components are represented once in the product graph.
  const whole = id === 'humanoid';
  const chosen = whole ? parts : [parts[0]!];
  const g = mergeGeometries(
    chosen.map((p) => (whole ? p.geo.translate(p.center.x, p.center.y, p.center.z) : p.geo)),
  );
  parts.forEach((p) => p.geo.dispose());
  g.center();
  g.computeBoundingBox();
  const size = g.boundingBox!.getSize(new Vector3()),
    scale = (whole ? 1.86 : 1.36) / Math.max(size.x, size.y, size.z);
  return g.scale(scale, scale, scale).translate(0, scale * size.y * 0.5, 0);
}
