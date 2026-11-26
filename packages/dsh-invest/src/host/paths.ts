/**
 * 宿主路径规则里**跨模块共享**的那两条:投资数据根与 `DSH home`。
 *
 * 端点记录(`$DSH_HOME/invest/hosts`)、行情湖(`$DSH_HOME/invest/lake`)与
 * 各模块的工作区数据必须落在同一套根下 —— 两个模块各写一遍 `DSH_HOME ?? ~/.dsh`,
 * 结果就是 CLI 与宿主在 `DSH_HOME` 未设置时看同一个目录、设了之后各看各的。
 * 所以只留这一份。
 *
 * 依赖只有 node 内建:湖的路径模块要 import 它,不能因此把 home 解析变成有环的。
 * @module dsh-invest/host/paths
 */

import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * 投资数据在工作区里的相对段。
 *
 * 单个工作区只有这一个数据根:图库、设置、缓存、自选、交易数据都在它下面。行情湖
 * 也早就在 `<workspace>/.dsh/invest/lake`,所以这里不再造一个与它并列的目录名。
 */
export const INVEST_SEGMENTS = ['.dsh', 'invest'] as const;

/**
 * 工作区里的投资数据根。
 * @param root - 工作区根。
 * @returns `<root>/.dsh/invest`(不保证存在)。
 */
export function investDir(root: string): string {
  return join(root, ...INVEST_SEGMENTS);
}

/**
 * DSH 的全局 home。
 * @param env - 读 `DSH_HOME` 的环境;缺省是进程环境。
 * @returns 绝对路径(不保证存在)。
 */
export function dshHome(env: NodeJS.ProcessEnv = process.env): string {
  return env.DSH_HOME ?? join(homedir(), '.dsh');
}

/**
 * 全局投资 home:与 `cache/`、`lake/`、`logs/` 同级。
 * @param env - 读 `DSH_HOME` 的环境;缺省是进程环境。
 * @returns 绝对路径(不保证存在)。
 */
export function globalInvestDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(dshHome(env), 'invest');
}
