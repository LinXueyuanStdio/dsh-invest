/**
 * 晋升:把预览通道发布过的**同一个版本**从 `next` 搬到 `latest`。
 *
 * 为什么是一条独立命令:`publish` 的判据明确拒绝「给已发布版本挂新 tag」
 * (照 references/deepseek-harness 的 `scripts/release/publish.ts:119`),而晋升
 * 恰恰就是这件事 —— 塞进 publish 会让「重跑一次发布是幂等的」这条性质失效。
 *
 * 两个 tag 同时指向同一个版本只允许出现在这里,而且是同一条命令的中间态:搬完
 * `latest` 立刻删 `next`。中途失败留下两边都指向它时,再跑一次会把 `next` 删掉。
 *
 * 不重新打包:晋升必须拿当初发布的那份 tarball 目录跑,并核对 registry 上的
 * integrity —— 否则「晋升的是被验证过的那些字节」就只是说法。
 */
import { attemptEchoed, npmCommand } from './process.mjs';
import { CHANNEL_TAGS, promoteProblem } from './channels.mjs';
import { DEFAULT_REGISTRY, registryDistTags, registryState } from './publish.mjs';
import { integrityOf, packedMembers } from './tarball.mjs';

/**
 * 按打包目录晋升每个成员。
 * @param directory - 含 `publish-order.txt` 的目录,必须是当初发布用的那一份。
 * @param overrides - 注入点:dryRun / members / npm / registry / tags / integrity / execute / log。
 * @returns `{promoted, skipped}`;`skipped` 是已经晋升过的成员。
 */
export async function promoteRelease(directory, overrides = {}) {
  const dryRun = overrides.dryRun === true;
  const npm = overrides.npm ?? npmCommand();
  const log = overrides.log ?? ((line) => console.log(line));
  const tags = overrides.tags ?? ((name, target) => registryDistTags(npm, name, target));
  const registry = overrides.registry ?? ((name, version, target) => registryState(npm, name, version, target));
  const integrity = overrides.integrity ?? integrityOf;
  const execute = overrides.execute ?? ((args) => {
    const result = attemptEchoed(npm, args);
    if (result.status !== 0) {
      throw new Error(`npm ${args.join(' ')} 失败:\n${result.stdout}${result.stderr}`);
    }
  });
  const members = (overrides.members ?? packedMembers(directory)).map((member) => ({
    ...member,
    registry: member.registry ?? DEFAULT_REGISTRY,
  }));

  // 全部成员先预检完,再动 registry:搬到一半才发现某个包不合格,已搬的那些收不回来。
  const planned = [];
  for (const member of members) {
    const current = tags(member.name, member.registry);
    const stable = current.get(CHANNEL_TAGS.stable);
    const candidate = current.get(CHANNEL_TAGS.latest);
    if (stable === member.version && candidate === undefined) {
      log(`${member.name}@${member.version} 已经是正式版,跳过`);
      continue;
    }
    const problem = promoteProblem({ version: member.version, tags: current });
    if (problem !== undefined) throw new Error(`${member.name}: ${problem}`);
    const state = registry(member.name, member.version, member.registry);
    if (state.kind !== 'present') {
      throw new Error(`${member.name}@${member.version} 不在 registry 上,不能晋升`);
    }
    if (state.integrity !== integrity(member.tarball)) {
      throw new Error(
        `${member.name}@${member.version} 的 registry 内容与打包目录不一致 —— 晋升的不是当初发布的那份字节\n`
        + `  registry: ${state.integrity}\n  packed:   ${integrity(member.tarball)}\n`
        + '找回当初发布用的打包目录,或者重新走一次候选发布。',
      );
    }
    planned.push(member);
  }

  let promoted = 0;
  for (const member of planned) {
    const head = `${member.name}@${member.version}: ${CHANNEL_TAGS.latest} → ${CHANNEL_TAGS.stable}`;
    if (dryRun) {
      log(`${head}(演练,没动 registry)`);
      promoted += 1;
      continue;
    }
    execute(['dist-tag', 'add', `${member.name}@${member.version}`, CHANNEL_TAGS.stable, '--registry', member.registry]);
    execute(['dist-tag', 'rm', member.name, CHANNEL_TAGS.latest, '--registry', member.registry]);
    const after = tags(member.name, member.registry);
    if (after.get(CHANNEL_TAGS.stable) !== member.version) {
      throw new Error(`${member.name}: 晋升后 ${CHANNEL_TAGS.stable} 没有指向 ${member.version}`);
    }
    if (after.get(CHANNEL_TAGS.latest) !== undefined) {
      throw new Error(`${member.name}: 晋升后 ${CHANNEL_TAGS.latest} 仍然指向 ${after.get(CHANNEL_TAGS.latest)}`);
    }
    log(head);
    promoted += 1;
  }

  log(`\n${dryRun ? '演练' : '晋升'}完成:${members.length} 个包,${promoted} ${dryRun ? '个会晋升' : '个已晋升'},${members.length - planned.length} 个已是正式版`);
  return { promoted, skipped: members.length - planned.length };
}
