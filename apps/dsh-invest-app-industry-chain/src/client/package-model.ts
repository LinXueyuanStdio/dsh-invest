import { partBuilder } from './parts.ts';
import type { Product } from '../shared/chains.ts';

export const packageLabels: Product[] = [
  'chip-gpu',
  'chip-interposer',
  'chip-abfBoard',
  'chip-hbm',
  'chip-bump',
  'chip-balls',
];

// 2.5D 封装示意，垂直间距、焊点和布线放大，便于点选。
export function packageParts() {
  const { kit, build, block, shaft } = partBuilder();
  const gold = 0xffc35c,
    mask = 0x047870,
    die = 0x183e70,
    cyan = 0x41edff,
    ink = 0x0c1c33;
  build('chip-balls', [0, -4.3, 0], () => {
    for (let i = -9; i <= 9; i++)
      for (let j = -7; j <= 7; j++) {
        if (Math.abs(i) < 4 && Math.abs(j) < 3) continue;
        shaft(0xbcd8ef, i * 0.37, -0.72, j * 0.37, 0.103, 0.2, 0, 0, 0.12);
      }
  });
  build('chip-abfBoard', [0, -2.7, 0], () => {
    block(mask, 0, -0.45, 0, 7.7, 0.34, 6.2, 0.08);
    for (const y of [-0.52, -0.395]) block(0xca9569, 0, y, 0, 7.705, 0.018, 6.205);
    for (const s of [-1, 1]) {
      for (let i = -12; i <= 12; i++) {
        block(gold, i * 0.275, -0.273, s * 2.63, 0.06, 0.015, 0.6);
        block(i % 4 === 0 ? gold : ink, i * 0.275, -0.21, s * 2.88, 0.19, 0.115, 0.18, 0.025);
      }
      for (let i = -8; i <= 8; i++) block(gold, s * 3.55, -0.266, i * 0.28, 0.27, 0.026, 0.1);
    }
  });
  build('chip-interposer', [0, -1, 0], () => {
    block(0x6084c4, 0, -0.17, 0, 6.72, 0.22, 4.92, 0.045);
    block(ink, 0, -0.054, 0, 6.64, 0.013, 4.84);
    for (let i = -18; i <= 18; i++) {
      block(i % 2 === 0 ? gold : cyan, 0, -0.044, i * 0.12, 6.48, 0.008, 0.026);
      block(0x3980e9, i * 0.166, -0.039, 0, 0.018, 0.006, 4.62);
    }
  });
  build('chip-bump', [0, 0.6, 0], () => {
    for (let x = -10; x <= 10; x++)
      for (let z = -7; z <= 7; z++) shaft(gold, x * 0.3, 0.04, z * 0.294, 0.066, 0.146, 0, 0, 0.055);
  });
  build('chip-gpu', [-0.8, 3.9, 0], () => {
    block(ink, 0, 0.34, 0, 3.12, 0.455, 4.44, 0.04);
    block(gold, 0, 0.57, 0, 3.06, 0.03, 4.36);
    block(die, 0, 0.62, 0, 3, 0.07, 4.3);
    for (let i = -3; i <= 3; i++)
      for (let j = -4; j <= 4; j++) {
        const x = i * 0.41,
          z = j * 0.46;
        block(i === 0 ? 0x1faac7 : j % 2 === 0 ? 0x3859b8 : 0x416bc4, x, 0.67, z, 0.38, 0.03, 0.427);
        for (let k = -1; k <= 1; k++)
          block(i === 0 ? 0x92f2ff : 0x1f3982, x + k * 0.081, 0.689, z, 0.032, 0.012, 0.34);
      }
  });
  for (const s of [1, -1])
    for (const z of [-1.5, 0, 1.5])
      build('chip-hbm', [s * 1.33, 2.24, z * 0.28], () => {
        const x = s * 2.42;
        block(gold, x, 0.17, z, 1.37, 0.115, 1.36, 0.02);
        for (let layer = 0; layer < 8; layer++) {
          block(layer % 2 ? 0x168fb7 : die, x, 0.267 + layer * 0.08, z, 1.35, 0.071, 1.32, 0.018);
        }
        for (let i = -2; i <= 2; i++) block(cyan, x + i * 0.239, 0.87, z, 0.205, 0.016, 1.18);
      });
  return kit;
}
