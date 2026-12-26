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
import { miniature } from './humanoid.ts';
import type { Product, Model } from '../shared/chains.ts';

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
export function product(id: Model, detail?: Product) {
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
  switch (detail) {
    case 'chip-cowos':
    case 'chip-accelerator':
      box(0, 0.12, 0, 1.64, 0.17, 1.32, 0x19736d, 0.04);
      box(0, 0.24, 0, 1.48, 0.084, 1.1, metal);
      box(0, 0.38, 0, 0.62, 0.22, 1, dark, 0.025);
      for (const x of [-1, 1]) {
        for (let i = -1; i <= 1; i++) {
          for (let j = 0; j < 4; j++)
            box(0.51 * x, 0.322 + j * 0.075, i * 0.334, 0.315, 0.066, 0.294, j % 2 ? blue : cyan);
          box(x * 0.146, 0.502, i * 0.316, 0.26, 0.034, 0.294, i === 0 ? blue : 0x4461ba);
        }
        for (let i = -5; i <= 5; i++) box(i * 0.13, 0.216, x * 0.591, 0.064, 0.038, 0.076, gold);
      }
      break;
    case 'chip-balls':
    case 'chip-bump':
      box(0, 0.08, 0, 1.48, 0.14, 1.48, 0x145564, 0.04);
      for (let x = -3; x <= 3; x++)
        for (let z = -3; z <= 3; z++)
          drum(x * 0.19, 0.236, z * 0.19, 0.069, 0.17, detail === 'chip-bump' ? gold : ice);
      break;
    case 'chip-cmp':
    case 'chip-clean':
      box(0, 0.15, 0, 1.55, 0.28, 1.34, ice, 0.06);
      drum(0, 0.318, 0, 0.625, 0.125, dark);
      drum(0, 0.392, 0, 0.581, 0.043, detail === 'chip-cmp' ? 0xffc667 : cyan);
      drum(-0.545, 0.75, -0.46, 0.113, 0.92, metal);
      box(-0.17, 1.14, -0.186, 0.93, 0.15, 0.22, blue, 0.03).rotateY(-0.46);
      drum(0.131, 0.837, 0.02, 0.097, 0.51, metal);
      drum(0.131, 0.544, 0.02, 0.312, 0.18, blue);
      drum(0.131, 0.452, 0.02, 0.34, 0.04, ice);
      break;
    case 'chip-ald':
    case 'chip-cvd':
    case 'chip-pvd':
      box(0, 0.17, 0, 1.6, 0.32, 1.18, metal, 0.055);
      for (let i = 0; i < (detail === 'chip-ald' ? 2 : 3); i++) {
        const a = (i * tau) / 3;
        const x = 0.47 * Math.cos(a),
          z = 0.44 * Math.sin(a);
        drum(x, 0.64, z, 0.327, 0.62, dark);
        drum(x, 0.73, z, 0.331, 0.15, detail === 'chip-cvd' ? gold : cyan);
        drum(x, 1, z, 0.326, 0.114, ice, 0.25);
        drum(x, 1.11, z, 0.092, 0.12, blue);
      }
      break;
  }
  if (parts.length) return finish();
  switch (id) {
    case 'vision':
    case 'imu':
    case 'compute':
    case 'control':
    case 'motor':
    case 'rotary':
    case 'linear':
    case 'hand':
    case 'force':
    case 'encoder':
    case 'reducer':
    case 'screw':
    case 'bearing':
    case 'driver':
    case 'frameBody':
    case 'humanoid':
      return miniature(id)!;
    case 'fab':
    case 'factory':
      box(0, 0.34, 0, 1.58, 0.67, 1.22, ice, 0.06);
      box(0, 0.71, 0, 1.61, 0.115, 1.26, metal);
      for (const x of [-0.52, 0, 0.52]) {
        box(x, 0.416, 0.616, 0.39, 0.22, 0.036, blue);
        box(x, 0.427, 0.64, 0.035, 0.23, 0.025, ice);
        drum(x, 0.818, 0.245, 0.19, 0.22, dark);
        drum(x, 0.936, 0.245, 0.15, 0.025, cyan);
        drum(x, 0.95, -0.38, 0.13, 0.46, metal);
      }
      break;
    case 'inspect':
    case 'probe': {
      // 两侧探针臂与上方光学物镜分别对应电测和量测。
      const probe = id === 'probe';
      box(0, 0.15, 0, 1.56, 0.28, 1.18, probe ? dark : ice, 0.08);
      drum(0, 0.32, 0.05, 0.55, 0.11, metal);
      drum(0, 0.39, 0.05, 0.47, 0.045, 0x625de4);
      for (const x of [-0.61, 0.61]) {
        box(x, 0.68, -0.32, 0.16, 0.84, 0.28, metal);
        if (probe) {
          drum(x, 0.5, 0.24, 0.15, 0.4, gold);
          beam([x, 0.7, 0.24], [0.37 * x, 0.45, 0.12], 0.044, ice);
        }
      }
      box(0, 1.08, -0.24, 1.51, 0.21, 0.46, probe ? blue : dark, 0.05);
      if (probe) {
        drum(0, 0.9, 0, 0.36, 0.23, ice);
        for (let i = -2; i <= 2; i++) drum(i * 0.112, 0.62, 0, 0.022, 0.33, gold);
      } else {
        drum(0, 1.09, 0.08, 0.22, 0.59, ice);
        drum(0, 0.71, 0.08, 0.128, 0.2, dark, 0.214);
        drum(0, 0.515, 0.08, 0.19, 0.19, cyan, 0.048);
      }
      break;
    }
    case 'etch':
    case 'deposit': {
      const plasma = id === 'etch';
      box(0, 0.17, 0, 1.45, 0.31, 1.06, dark, 0.052);
      for (const x of plasma ? [0] : [-0.37, 0.37]) {
        const r = plasma ? 0.58 : 0.34;
        drum(x, 0.65, 0, r, 0.68, metal);
        for (let i = 0; i < (plasma ? 2 : 5); i++)
          drum(x, 0.43 + i * (plasma ? 0.37 : 0.105), 0, r + 0.017, 0.059, plasma ? ice : cu);
        if (plasma) drum(x, 0.62, 0, r + 0.02, 0.23, 0xa64bff);
        drum(x, 1, 0, r + 0.025, 0.13, ice, r * 0.65);
        drum(x, 1.14, 0, r * 0.42, 0.17, plasma ? dark : blue);
      }
      break;
    }
    case 'bond':
    case 'test': {
      const bond = id === 'bond';
      box(0, 0.195, 0, 1.54, 0.36, 1.02, ice, 0.055);
      box(0, 0.39, 0.04, 1.42, 0.06, 0.8, 0x156c77);
      for (let i = -2; i <= 2; i++)
        for (let j = -1; j <= 1; j++)
          box(i * 0.267, 0.47, 0.05 + j * 0.24, 0.218, 0.1, 0.186, (i + j) % 3 ? dark : gold);
      if (bond) {
        box(-0.53, 0.8, -0.28, 0.33, 0.95, 0.45, metal);
        box(-0.18, 1.19, -0.12, 1.16, 0.23, 0.43, blue, 0.06);
        drum(0.24, 0.987, 0.05, 0.15, 0.43, dark);
        drum(0.24, 0.671, 0.05, 0.039, 0.201, gold, 0.12);
      } else {
        for (const x of [-0.6, 0.6]) drum(x, 0.74, -0.35, 0.074, 0.94, metal);
        box(0, 1, -0.16, 1.38, 0.39, 0.66, dark, 0.066);
        for (let i = -2; i <= 2; i++) box(i * 0.23, 1, 0.174, 0.138, 0.096, 0.022, i === 2 ? gold : cyan);
      }
      break;
    }
    case 'tools':
    case 'lithography':
    case 'formation':
    case 'coating':
      box(0, 0.1, 0, 1.55, 0.2, 1.05, dark, 0.05);
      box(-0.42, 0.59, 0, 0.64, 1.03, 0.97, ice, 0.045);
      box(0.35, 0.84, -0.18, 0.89, 0.59, 0.61, white, 0.04);
      box(0.38, 0.31, 0, 0.86, 0.3, 0.96, metal, 0.04);
      box(-0.42, 0.73, 0.49, 0.5, 0.32, 0.023, blue);
      for (let i = 0; i < 3; i++) box(-0.44, 0.65 + i * 0.075, 0.51, 0.33, 0.024, 0.023, cyan);
      drum(0.39, 0.485, 0.22, 0.295, 0.032, 0x664bd5);
      if (id === 'lithography') {
        drum(0.39, 0.91, 0.265, 0.24, 0.57, dark, 0.29);
        drum(0.39, 0.61, 0.265, 0.115, 0.1, cyan);
        drum(0.39, 1.2, 0.265, 0.26, 0.052, gold);
      } else {
        for (let i = 0; i < 3; i++) box(0.15 + 0.215 * i, 0.79, 0.2, 0.16, 0.32, 0.13, blue);
        drum(-0.42, 1.18, 0.21, 0.059, 0.16, gold);
      }
      break;
    case 'eda':
    case 'simulation':
      box(0, 0.049, 0, 1.13, 0.1, 0.5, metal);
      box(0, 0.28, 0, 0.19, 0.47, 0.23, dark);
      box(0, 0.76, 0, 1.54, 0.91, 0.145, dark, 0.05);
      for (let j = -3; j <= 3; j++)
        for (let i = -2; i <= 2; i++)
          if ((i * j) % 3 !== 1)
            box(j * 0.195, 0.76 + i * 0.15, 0.078, 0.161, 0.117, 0.03, (i - j) % 3 ? blue : cyan);
      break;
    case 'mask':
    case 'design':
      box(0, 0.1, 0, 1.4, 0.14, 1.4, metal);
      for (let j = -3; j <= 3; j++)
        for (let i = -3; i <= 3; i++) {
          box(j * 0.18, 0.184, i * 0.18, 0.167, 0.034, 0.166, id === 'design' ? blue : dark);
          if ((i * j) % 2 === 0) box(j * 0.18, 0.206, i * 0.18, 0.113, 0.021, 0.066, id === 'mask' ? ice : gold);
        }
      break;
    case 'carrier':
      for (let i = 0; i < 4; i++) box(0, 0.11 + i * 0.089, 0, 1.33, 0.083, 1.28, i % 2 ? 0x17806b : cu, 0.03);
      for (let j = -3; j <= 3; j++)
        for (let i = -3; i <= 3; i++)
          if (Math.abs(i) + Math.abs(j) > 1) drum(i * 0.173, 0.44, j * 0.171, 0.052, 0.063, gold);
      break;
    case 'ip':
    case 'memory':
    case 'package':
    case 'powerChip':
    case 'bms':
    case 'relay': {
      const layers = id === 'memory' ? 7 : id === 'package' ? 3 : 1;
      box(0, 0.12, 0, 1.32, 0.15, 1.32, 0x177d83, 0.04);
      for (let i = 0; i < layers; i++) {
        box(0, 0.26 + 0.114 * i, 0, 0.92, 0.125, 0.92, dark, 0.032);
        box(0, 0.33 + 0.114 * i, 0, 0.81, 0.034, 0.81, metal);
      }
      for (let i = -4; i <= 4; i++)
        for (const j of [-1, 1]) {
          box(i * 0.128, 0.19, j * 0.61, 0.067, 0.05, 0.31, gold);
          box(j * 0.61, 0.19, i * 0.128, 0.31, 0.05, 0.067, gold);
        }
      const y = 0.244 + 0.114 * layers;
      for (const x of [-1, 1])
        for (const z of [-1, 1]) box(x * 0.184, y, z * 0.184, 0.342, 0.05, 0.342, x === z ? blue : cyan);
      break;
    }
    case 'substrate':
      for (let j = 0; j < 4; j++) drum(0, 0.15 + j * 0.121, 0, 0.695, 0.084, j === 3 ? 0x594fde : metal);
      for (let i = -3; i <= 3; i++) {
        const d = 2 * Math.sqrt(0.69 ** 2 - (i * 0.19) ** 2);
        box(i * 0.19, 0.558, 0, 0.012, 0.01, d, cyan);
        box(0, 0.558, i * 0.19, d, 0.01, 0.012, cyan);
      }
      break;
    case 'server':
    case 'cloud':
    case 'inverter':
    case 'switchgear':
    case 'charging':
    case 'meter':
    case 'dispatch':
      for (let i = -1; i <= 1; i++) {
        box(i * 0.468, 0.6, 0, 0.434, 1.19, 0.734, id === 'server' ? dark : ice, 0.055);
        for (let j = 0; j < 6; j++) {
          box(i * 0.468, 0.18 + j * 0.155, 0.375, 0.33, 0.113, 0.036, dark);
          box(i * 0.468 - 0.08, 0.18 + j * 0.155, 0.405, 0.132, 0.044, 0.029, (i + j) % 3 === 0 ? gold : cyan);
        }
      }
      break;
    case 'tracker':
    case 'epc':
      return product('solar');
    case 'frame':
    case 'steel':
    case 'magnet':
      return product('aluminium');
    case 'transmit':
      return product('tower');
    case 'distribution':
    case 'hvdc':
    case 'substation':
      return product('transformer');
    case 'recycling':
      return product('grid');
    case 'pack':
      return product('storage');
    case 'diamond':
    case 'insulation':
      return product('cable');
    case 'chem':
      for (let i = -1; i <= 1; i++) {
        const x = i * 0.45;
        drum(x, 0.56, 0, 0.211, 1.05, i === 0 ? blue : metal);
        drum(x, 1.174, 0, 0.211, 0.178, ice, 0.072);
        drum(x, 1.32, 0, 0.065, 0.15, gold);
        drum(x, 0.9, 0, 0.216, 0.117, i === 0 ? cyan : dark);
      }
      break;
    case 'resist':
      for (const x of [-0.315, 0.315]) {
        box(x, 0.417, 0, 0.581, 0.801, 0.61, 0x9c461b, 0.109);
        drum(x, 0.873, 0, 0.137, 0.2, 0xbd612a);
        drum(x, 1, 0, 0.185, 0.124, dark);
        box(x, 0.406, 0.311, 0.414, 0.38, 0.024, ice);
        box(x, 0.493, 0.329, 0.335, 0.098, 0.025, gold);
      }
      break;
    case 'brine':
      return product('electrolyte');
    case 'film':
    case 'separator':
      return product('glass');
    case 'crystal':
      drum(0, 0.64, 0, 0.464, 1.12, metal);
      drum(0, 1.293, 0, 0.46, 0.19, ice, 0.135);
      break;
    case 'rare':
    case 'bauxite':
    case 'silverOre':
      return product('ore');
    case 'graphite':
    case 'anode':
      return product('silicon');
    case 'salt':
    case 'soda':
      return product('lithium');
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
  return finish();
  function finish() {
    const geo = mergeGeometries(parts);
    parts.forEach((g) => g.dispose());
    return geo;
  }
}
