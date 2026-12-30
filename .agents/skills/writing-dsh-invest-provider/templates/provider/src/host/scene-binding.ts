/**
 * 业务场景绑定。应用声明 __slug__:hot-stocks 第 1 版，校验 { market, rows }。
 * 声明和绑定可按任意顺序加载。只声明本包支持的版本，不依赖启动时的 scenes() 快照。
 */
import type { SceneBinding } from 'dsh-invest';

interface SceneSeam {
  provideSceneBinding?(binding: SceneBinding): (() => void) | void;
}

/** 由 ctx.effect 托管。按需在 binding 中提供 available、supports 或纯函数 adapt。 */
export function bindScene(seam: SceneSeam, binding: SceneBinding): () => void {
  const dispose = seam.provideSceneBinding?.(binding);
  return typeof dispose === 'function' ? dispose : () => {};
}
