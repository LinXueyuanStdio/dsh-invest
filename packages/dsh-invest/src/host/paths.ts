/**
 * 宿主路径规则里**跨模块共享**的那一条:`DSH home`。
 *
 * 端点记录(`$DSH_HOME/invest/hosts`)与行情湖(`$DSH_HOME/invest/lake`)必须落在
 * 同一个 home 下 —— 两个模块各写一遍 `DSH_HOME ?? ~/.dsh`,结果就是 CLI 与宿主
 * 在 `DSH_HOME` 未设置时看同一个目录、设了之后各看各的。所以只留这一份。
 *
 * 依赖只有 node 内建:湖的路径模块要 import 它,不能因此把 home 解析变成有环的。
 * @module dsh-invest/host/paths
 */

import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * DSH 的全局 home。
 * @param env - 读 `DSH_HOME` 的环境;缺省是进程环境。
 * @returns 绝对路径(不保证存在)。
 */
export function dshHome(env: NodeJS.ProcessEnv = process.env): string {
  return env.DSH_HOME ?? join(homedir(), '.dsh');
}
