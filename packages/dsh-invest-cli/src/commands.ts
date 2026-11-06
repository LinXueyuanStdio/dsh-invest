import { version } from '../package.json';

import type { IO } from './main.ts';

/**
 * 版本号来自**构建时**内联的 package.json:运行期不读盘、不连宿主、不 spawn。
 * 因此 `version` 在任何机器状态下都能回答。
 */
export function runVersion(io: IO): number {
  io.stdout(`dsh-invest ${version}\n`);
  return 0;
}
