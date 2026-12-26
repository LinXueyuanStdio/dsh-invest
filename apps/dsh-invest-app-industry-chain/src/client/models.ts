import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Matrix4,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Product } from '../shared/chains.ts';

const ice = 0xdceef9,
  white = 0xfcffff,
  dark = 0x193349,
  metal = 0x7899bd,
  cu = 0xf28a46,
  blue = 0x2969c9,
  cyan = 0x26e4ef,
  gold = 0xffbd4d;
const tau = Math.PI * 2;

// 将同一模型的小零件烘成一张顶点色网格。货物和站台共享几何体，整件产品一次绘制。
export function product(id: Product) {
  const parts: BufferGeometry[] = [];
  function add(g: BufferGeometry, tint: number, x: number, y: number, z: number) {
    const geo = g.index ? g.toNonIndexed() : g;
    const color = new Color(tint);
    const values = new Float32Array(geo.attributes.position!.count * 3);
    for (let i = 0; i < values.length; i += 3) color.toArray(values, i);
    geo.setAttribute('color', new Float32BufferAttribute(values, 3));
    geo.deleteAttribute('uv');
    parts.push(geo.translate(x, y, z));
    if (geo !== g) g.dispose();
    return geo;
  }
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: number, r = 0) =>
    add(r ? new RoundedBoxGeometry(w, h, d, 2, r) : new BoxGeometry(w, h, d), c, x, y, z);
  const drum = (x: number, y: number, z: number, r: number, h: number, c: number, top = r) =>
    add(new CylinderGeometry(top, r, h, 24), c, x, y, z);
  function beam(a: number[], b: number[], radius: number, color: number) {
    const start = new Vector3().fromArray(a),
      end = new Vector3().fromArray(b);
    const mid = start.clone().lerp(end, 0.5);
    const g = new CylinderGeometry(radius, radius, start.distanceTo(end), 6);
    g.applyMatrix4(
      new Matrix4().lookAt(end, start, new Vector3(0, 1, 0)).multiply(new Matrix4().makeRotationX(Math.PI / 2)),
    );
    add(g, color, mid.x, mid.y, mid.z);
  }
  function panel(z: number) {
    box(0, 0.12, z, 1.42, 0.14, 0.86, metal, 0.04);
    for (let i = -2; i <= 2; i++)
      for (let j = -1; j <= 1; j++) {
        box(i * 0.275, 0.21, z + j * 0.27, 0.258, 0.05, 0.25, (j + i) % 2 === 0 ? 0x2442ab : 0x397ce2);
        box(i * 0.275, 0.237, z + j * 0.27, 0.012, 0.008, 0.25, ice);
      }
  }
  switch (id) {
    case 'battery':
      for (let i = -1; i <= 1; i++)
        for (let j = 0; j < 2; j++) {
          const x = i * 0.44,
            z = j * 0.445 - 0.22;
          drum(x, 0.5, z, 0.215, 0.96, j ? 0x078eac : 0x22bfce);
          drum(x, 0.91, z, 0.216, 0.11, dark);
          drum(x, 0.995, z, 0.209, 0.07, white);
          drum(x, 1.05, z, 0.105, 0.06, metal);
          drum(x, 0.09, z, 0.216, 0.09, ice);
          box(x, 0.54, z + 0.211, 0.055, 0.33, 0.012, white);
          box(x, 0.54, z + 0.213, 0.21, 0.05, 0.012, white);
        }
      break;
    case 'car':
      box(0, 0.33, 0, 1.75, 0.41, 0.84, 0x28c3fa, 0.16);
      box(-0.1, 0.56, 0, 1.02, 0.44, 0.73, dark, 0.18);
      box(-0.1, 0.765, 0, 0.68, 0.051, 0.57, ice, 0.025);
      for (const side of [-1, 1]) {
        box(0.77, 0.39, 0.25 * side, 0.2, 0.09, 0.205, white, 0.04);
        box(-0.81, 0.38, 0.26 * side, 0.13, 0.11, 0.19, 0xff6255);
        box(-0.1, 0.615, 0.36 * side, 0.045, 0.21, 0.04, metal);
        for (const x of [-0.54, 0.54]) {
          add(new CylinderGeometry(0.207, 0.207, 0.125, 20).rotateX(Math.PI / 2), dark, x, 0.21, 0.407 * side);
          add(new CylinderGeometry(0.12, 0.12, 0.14, 16).rotateX(Math.PI / 2), ice, x, 0.21, 0.41 * side);
        }
      }
      break;
    case 'storage':
    case 'grid':
      box(0, 0.46, 0, 1.53, 0.91, 0.83, ice, 0.055);
      box(0, 0.94, 0, 1.57, 0.065, 0.9, metal);
      for (let i = -3; i <= 3; i++) box(i * 0.202, 0.46, 0.423, 0.17, 0.77, 0.026, i === 2 ? blue : 0x9cb8cb);
      for (let j = 0; j < 6; j++) box(0.77, 0.32 + j * 0.075, 0, 0.03, 0.032, 0.59, dark);
      box(0, 0.16, 0.45, 1.47, 0.08, 0.03, cyan);
      if (id === 'grid')
        for (let i = -1; i < 2; i++) {
          drum(i * 0.45, 1.14, 0, 0.045, 0.36, cu);
          for (let k = 0; k < 4; k++) drum(i * 0.45, 1 + k * 0.07, 0, 0.107, 0.032, blue);
        }
      break;
    case 'electrolyte':
      for (const x of [-0.34, 0.34]) {
        drum(x, 0.39, 0, 0.325, 0.72, 0x32c1cc);
        drum(x, 0.81, 0, 0.325, 0.12, ice, 0.13);
        drum(x, 0.925, 0, 0.134, 0.12, dark);
        for (const y of [0.08, 0.63]) drum(x, y, 0, 0.34, 0.067, ice);
        box(x, 0.35, 0.317, 0.24, 0.25, 0.023, white);
        box(x, 0.35, 0.332, 0.115, 0.115, 0.02, blue);
      }
      break;
    case 'foil':
    case 'wire':
    case 'cable':
      for (const x of [-0.35, 0.35]) {
        const c = id === 'cable' ? dark : cu;
        drum(x, 0.455, 0, 0.31, 0.77, c);
        for (const y of [0.068, 0.85]) drum(x, y, 0, 0.35, 0.08, id === 'foil' ? cu : metal);
        for (let j = 0; j < 10; j++)
          drum(x, 0.13 + 0.069 * j, 0, 0.318, 0.019, id === 'foil' ? 0xffb164 : id === 'wire' ? gold : blue);
        drum(x, 0.925, 0, 0.16, 0.12, ice);
        drum(x, 0.99, 0, 0.112, 0.018, dark);
      }
      break;
    case 'aluminium':
    case 'copper':
    case 'silver':
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 3; j++) {
          const c = id === 'copper' ? (i % 2 ? cu : 0xffac6b) : i % 2 ? ice : white;
          const g = box(0, i * 0.184 + 0.1, (j - 1) * 0.35, 1.34, 0.17, 0.324, c, 0.039);
          if (i % 2) g.rotateY(Math.PI / 2);
        }
      for (const x of [-0.34, 0.34]) box(x, 0.38, 0, 0.057, 0.77, 1.38, id === 'copper' ? dark : blue);
      break;
    case 'tower':
      for (const x of [-1, 1])
        for (const z of [-1, 1]) {
          beam([x * 0.49, 0, z * 0.36], [x * 0.08, 1.57, z * 0.06], 0.046, metal);
          for (let i = 0; i < 4; i++) {
            const a = 0.49 - 0.1 * i,
              b = a - 0.1;
            beam([x * a, i * 0.39, z * a * 0.75], [-x * b, (i + 1) * 0.39, z * b * 0.75], 0.02, ice);
          }
        }
      for (const y of [0.98, 1.38]) {
        box(0, y, 0, 1.56, 0.09, 0.15, ice);
        for (const x of [-0.69, 0.69]) drum(x, y - 0.155, 0, 0.06, 0.25, cyan);
      }
      break;
    case 'transformer':
      box(0, 0.45, 0, 1.45, 0.78, 0.84, metal, 0.09);
      for (let i = -5; i <= 5; i++) box(i * 0.119, 0.45, 0.448, 0.048, 0.65, 0.161, ice);
      box(0, 0.857, 0, 1.5, 0.093, 1, dark);
      for (const i of [-1, 0, 1]) {
        drum(0.47 * i, 1.12, 0, 0.065, 0.47, cu);
        for (let j = 0; j < 4; j++) drum(0.47 * i, 0.94 + j * 0.087, 0, 0.138, 0.04, 0x68cce8);
      }
      break;
    case 'module':
    case 'solar':
      if (id === 'solar') {
        panel(-0.5);
        panel(0.5);
      } else panel(0);
      for (const g of parts) g.rotateX(0.53).translate(0, id === 'solar' ? 0.44 : 0.27, 0);
      for (const x of [-0.52, 0.52]) box(x, 0.256, 0, 0.07, 0.51, 0.081, metal);
      break;
    case 'glass':
    case 'cell':
    case 'wafer':
      for (let j = 0; j < 6; j++) {
        const y = j * 0.105 + 0.065;
        if (id === 'wafer') drum(0, y, 0, 0.686, 0.082, j % 2 ? 0x799bea : 0x374fac);
        else box(0, y, 0, 1.28, 0.075, 1.09, id === 'glass' ? 0x90e5fe : blue, 0.03);
      }
      if (id === 'cell') for (let i = -5; i <= 5; i++) box(i * 0.109, 0.633, 0, 0.012, 0.013, 1.06, white);
      if (id === 'wafer')
        for (let j = 0; j < 3; j++)
          add(new TorusGeometry(0.39 + j * 0.08, 0.009, 5, 40).rotateX(Math.PI / 2), cyan, 0, 0.634, 0);
      break;
    case 'cathode':
      drum(0, 0.22, 0, 0.63, 0.39, blue, 0.68);
      drum(0, 0.429, 0, 0.709, 0.078, metal);
      for (let i = 0; i < 47; i++) {
        const a = i * 2.4,
          r = Math.sqrt(i / 47) * 0.53;
        add(
          new SphereGeometry(0.117, 9, 7),
          i % 3 ? 0x38567b : cyan,
          r * Math.sin(a),
          0.84 - r * 0.62,
          r * Math.cos(a),
        );
      }
      break;
    case 'ore':
    case 'lithium':
    case 'silicon':
    case 'poly': {
      const palette = {
        ore: [cu, 0xbd5731, gold],
        lithium: [white, 0x9be2f6, 0xb4b6ff],
        silicon: [0x36516e, metal, ice],
        poly: [0xa9cdfc, 0x6670bd, 0x39497d],
      }[id];
      for (let i = 0; i < 11; i++) {
        const a = (i * tau) / 7,
          r = i < 7 ? 0.49 : 0.19,
          h = i < 7 ? 0.32 : i === 9 ? 0.79 : 0.55;
        const g = new IcosahedronGeometry(0.34, 0)
          .scale(0.85, h / 0.34, 0.84)
          .rotateY(a)
          .rotateZ(0.34 * Math.sin(a));
        add(g, palette[i % 3]!, Math.cos(a) * r, h * 0.8, Math.sin(a) * r);
      }
      break;
    }
  }
  const geo = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return geo;
}
