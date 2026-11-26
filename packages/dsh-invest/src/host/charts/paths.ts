/**
 * 图库在磁盘上的根。
 *
 * 单独一个文件是因为它被 store 与测试共用，而把它留在 store 里会让「测试要造一张图」
 * 不得不去拿整个门面。
 *
 * @module dsh-invest/host/charts/paths
 */

import { join } from 'node:path';
import { investDir } from '../paths.ts';

/** 图的存放目录。 */
export function chartsRoot(root: string): string {
  return join(investDir(root), 'charts');
}
