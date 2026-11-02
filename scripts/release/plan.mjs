/**
 * 发布计划的静态检查。
 *
 * 这一层只读清单,不碰文件内容、不跑命令:凡是"清单自己就能判错"的事都在这里,
 * 且每条失败都必须给出**怎么改**。因为发布链上后面的每一步(pack / publish)都会
 * 把这些错放大成"用户装不上",而到那时报错在 registry 那一侧,和我们自己的代码
 * 没有关系。
 */
import { INSTALL_SECTIONS, PEER_SECTIONS, internalEdges, publishOrder } from './order.mjs';

/** 能被 npm 接受的版本形态。 */
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u;

/**
 * 检查一个 workspace 能不能发,并算出顺序。
 * @param members - workspace 的全部成员。
 * @returns 全部成员、失败清单,以及(失败清单为空时才有的)发布顺序。
 */
export function planRelease(members) {
  const failures = [];
  const byName = new Map(members.map((member) => [member.name, member]));
  const publishable = members.filter((member) => !member.private)
    .sort((left, right) => left.name.localeCompare(right.name));

  for (const member of members) {
    if (typeof member.version !== 'string' || !VERSION.test(member.version)) {
      failures.push(`${member.name}: 版本号不可发布(${member.version ?? '缺失'})`);
    }

    for (const section of [...INSTALL_SECTIONS, ...PEER_SECTIONS]) {
      for (const [target, spec] of Object.entries(member.manifest[section] ?? {})) {
        if (!byName.has(target)) continue;
        if (String(spec).startsWith('workspace:')) continue;
        // 写成普通 semver 时 pnpm 会去 registry 找 —— 找到的是已发布的旧版,
        // 于是同一个进程里跑起两份实现(两份注册表、两套状态)。
        failures.push(`${member.name}: ${section}.${target} 没写 workspace: 协议(${spec})`);
      }
    }

    if (!member.private && member.manifest.publishConfig?.access !== 'public') {
      failures.push(`${member.name}: 没有 publishConfig.access: public —— 补上它,或把包设成 private: true`);
    }

    if (member.private) {
      const consumers = members.filter((other) => other.name !== member.name
        && internalEdges(other, INSTALL_SECTIONS, byName).some((edge) => edge.target.name === member.name));
      if (consumers.length > 0) {
        failures.push(`${member.name}: 是 private,却仍被 ${consumers.map((one) => one.name).join('、')} 安装依赖`);
      }
    }
  }

  if (failures.length > 0) return { members, failures, publishable, ordered: [], dropped: [] };

  try {
    const { ordered, dropped } = publishOrder(publishable, byName);
    return { members, failures, publishable, ordered, dropped };
  } catch (error) {
    failures.push(error.message);
    return { members, failures, publishable, ordered: [], dropped: [] };
  }
}

/**
 * 要求计划可用,否则带着全部失败一起抛。
 * @param members - workspace 的全部成员。
 * @returns 可用的计划。
 * @throws 计划里有任何一条失败。
 */
export function requirePlan(members) {
  const plan = planRelease(members);
  if (plan.failures.length > 0) {
    throw new Error(`发布计划不成立(${plan.failures.length} 项):\n${plan.failures.map((one) => `  ✗ ${one}`).join('\n')}`);
  }
  return plan;
}
