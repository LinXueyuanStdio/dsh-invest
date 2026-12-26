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

export interface Component {
  id: Product;
  geo: BufferGeometry;
  center: Vector3;
  travel: Vector3;
}
export function partBuilder(only?: Product) {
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
  return { kit, build, block, shaft, ball, ring };
}
