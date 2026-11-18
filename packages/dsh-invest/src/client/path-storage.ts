/**
 * 「上次停在哪个一级页面」的浏览器落盘。
 *
 * 与导航偏好（`dsh-invest:nav:v1`）同一层：这是「我这次怎么看」，丢了不致命。
 * 键名带 `v1`，以后换形状时换键而不是猜旧 JSON。
 *
 * 三处访问都包 try/catch：隐私模式下连读都可能抛 `SecurityError`。读不到就按
 * 「没有记录」处理，落点回导航第一项；写不进去也不该让切页失败。
 *
 * @module dsh-invest/client/path-storage
 */

/** 上次路径的 localStorage 键。 */
export const PATH_STORAGE_KEY = 'dsh-invest:path:v1';

/**
 * 读上次的页面路径。
 * @returns 非空路径；没有记录或存储不可用时 undefined。
 */
export function readLastPath(): string | undefined {
  try {
    const raw = globalThis.localStorage?.getItem(PATH_STORAGE_KEY);
    return typeof raw === 'string' && raw.trim() !== '' ? raw : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 记住当前页面路径。
 * @param path - 页面 id（同时是路由路径）。
 */
export function writeLastPath(path: string): void {
  try {
    globalThis.localStorage?.setItem(PATH_STORAGE_KEY, path);
  } catch {
    // 写不进去只影响「下次打开停在哪」，不该打断切页。
  }
}
