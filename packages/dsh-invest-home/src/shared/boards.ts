/**
 * 首页的**面(board)**:同一套卡片模型用在两个内容页上。
 *
 * 发现页与热榜共用「期望目录 → 宿主 join → 布局持久化 → 自定义弹窗 → masonry」
 * 这条链,区别只有:期望目录(seed/注册)、布局行、卡片组件席位与文案。
 *
 * @module dsh-invest-home/shared/boards
 */

/** 一个卡片面。 */
export type HomeBoard = 'discover' | 'hotboard';

/** 全部板面;顺序即「宿主诊断与动作里列出的顺序」。 */
export const HOME_BOARDS: readonly HomeBoard[] = Object.freeze(['discover', 'hotboard']);

/** 缺省板面:布局补丁/读取不带 board 时按发现页(旧客户端的语义)。 */
export const DEFAULT_HOME_BOARD: HomeBoard = 'discover';

/**
 * 收窄一个板面。
 * @param value - wire/参数里的值。
 * @returns 合法板面;认不出时 undefined(调用方决定是缺省还是 400)。
 */
export function homeBoardOf(value: unknown): HomeBoard | undefined {
  return value === 'discover' || value === 'hotboard' ? value : undefined;
}
