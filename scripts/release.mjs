#!/usr/bin/env node
/**
 * 发布链的唯一入口。四条命令对应一次发布的四个阶段:
 *
 *   order             谁必须先上 registry,以及清单层面的全部否决项(只读,不碰网络)
 *   pack              把这次要发的包打进一个目录,写下上传次序(不需要凭据)
 *   verify-installed  把那个目录装进一次性消费者,证明用户装得上(要网络,要几分钟)
 *   publish           按次序上传;对着 registry 三态决定"发还是跳过"(要凭据)
 *
 * 分成四步而不是一条命令,是因为它们需要的东西不一样:前两步只要 checkout,第三步
 * 要网络,第四步要 token。混在一起会让"只想看一眼顺序"的人也被迫提供 token。
 *
 * 用法:
 *   node scripts/release.mjs order
 *   node scripts/release.mjs pack      [--out dist/npm]
 *   node scripts/release.mjs verify-installed [--from dist/npm]
 *   node scripts/release.mjs publish   --channel latest|next [--from dist/npm] [--dry-run] [--provenance]
 *   node scripts/release.mjs promote   [--from dist/npm] [--dry-run]
 *
 * 两条通道的名字就是 npm dist-tag:`latest`(npm 默认安装目标)与 `next`。发布一条
 * 通道只发新版本;把 `next` 上的候选版本搬到 `latest` 是 `promote`,不重新打包。
 *
 * 走 pnpm 时不要加 `--`:pnpm 会把 `--` 原样传进来。`pnpm run release:publish --dry-run`。
 */
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { attempt, capture, isEntry } from './release/process.mjs';
import { parseChannel } from './release/channels.mjs';
import { DEFAULT_OUTPUT, packRelease } from './release/pack.mjs';
import { planRelease } from './release/plan.mjs';
import { promoteRelease } from './release/promote.mjs';
import { publishRelease } from './release/publish.mjs';
import { reportPlan } from './release/report.mjs';
import { packedMembers } from './release/tarball.mjs';
import { verifyInstalled } from './release/verify-installed.mjs';
import { readWorkspace } from './release/workspace.mjs';

const root = resolve(import.meta.dirname, '..');

/**
 * 要求当前 HEAD 正好打在某个 tag 上。
 *
 * 为什么默认不开:tag 约定还没定,而"发布必须从 tag 起"是一条**流程**约定,不是
 * 清单事实。等我们用 tag 记过一次发布,再把它变成默认。
 * @param prefix - tag 前缀,例如 `dsh-invest-v`。
 */
function requireTag(prefix) {
  let tag;
  try {
    tag = capture('git', ['describe', '--tags', '--exact-match', 'HEAD'], { cwd: root });
  } catch {
    throw new Error(`--require-tag 要求 HEAD 打在一个 tag 上,但 HEAD 没有 tag`);
  }
  if (!tag.startsWith(prefix)) throw new Error(`HEAD 的 tag 是 ${tag},不是 ${prefix}*`);
  console.log(`tag 检查:HEAD = ${tag}`);
}

/** 一个 git ref 是否存在(不存在时不该把「没拉过分支」说成「不在 main 上」)。 */
function refExists(ref) {
  const result = spawnStatus('git', ['rev-parse', '--verify', '--quiet', ref]);
  return result === 0;
}

/**
 * `latest` 通道的来源判据:HEAD 正好打在 `v<核心包版本>` 上,且在 main 上。
 *
 * 顺序不能反:先证明这个 tag 就是这次要发的版本,再证明它确实在主干上 —— 只查
 * 前缀会让 `v0.4.0` 的 tag 配 `0.5.0` 的 tarball 通过。
 * @param members - 打包目录里的成员。
 */
function requireLatestSource(members) {
  const core = members.find((member) => member.name === 'dsh-invest');
  if (core === undefined) throw new Error('打包目录里没有 dsh-invest,无法确认这次发布的版本名');
  let tag;
  try {
    tag = capture('git', ['describe', '--tags', '--exact-match', 'HEAD'], { cwd: root });
  } catch {
    throw new Error('latest 通道要求 HEAD 正好打在一个 tag 上,但 HEAD 没有 tag');
  }
  if (tag !== `v${core.version}`) {
    throw new Error(`latest 通道要求 HEAD 的 tag 是 v${core.version},实际是 ${tag}`);
  }
  const main = refExists('origin/main') ? 'origin/main' : refExists('main') ? 'main' : undefined;
  if (main === undefined) {
    throw new Error('latest 通道要求 HEAD 在 main 上,但本地既没有 origin/main 也没有 main —— 先 fetch');
  }
  if (spawnStatus('git', ['merge-base', '--is-ancestor', 'HEAD', main]) !== 0) {
    throw new Error(`HEAD 不在 ${main} 上;latest 只从 main 的 tag 出`);
  }
  console.log(`来源检查:HEAD = ${tag},在 ${main} 上`);
}

/** 跑 git 只要退出码。 */
function spawnStatus(command, args) {
  return attempt(command, args, { cwd: root }).status ?? 1;
}

/** 读 workspace 并算计划;顺带把顺序打出来。 */
async function planned() {
  const members = await readWorkspace(root);
  const plan = planRelease(members);
  return { members, plan };
}

async function main() {
  // pnpm 会把 `pnpm run x -- --flag` 里那个 `--` 原样传进来,而 parseArgs 见到它
  // 就停止解析选项 —— 于是 --dry-run 会变成一个位置参数。先把它摘掉。
  const { positionals, values } = parseArgs({
    args: process.argv.slice(2).filter((one) => one !== '--'),
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      from: { type: 'string' },
      channel: { type: 'string' },
      'dist-tag': { type: 'string' },
      'dry-run': { type: 'boolean' },
      provenance: { type: 'boolean' },
      'require-tag': { type: 'string' },
    },
  });
  const command = positionals[0] ?? 'order';

  if (command === 'order') {
    const { plan } = await planned();
    process.exitCode = reportPlan(plan) ? 0 : 1;
    return;
  }

  if (command === 'pack') {
    const { plan } = await planned();
    if (!reportPlan(plan)) {
      console.error('\n计划不成立,不打包。');
      process.exitCode = 1;
      return;
    }
    console.log('');
    await packRelease({ root, plan, destination: resolve(root, values.out ?? DEFAULT_OUTPUT) });
    return;
  }

  if (command === 'publish') {
    const directory = resolve(root, values.from ?? DEFAULT_OUTPUT);
    const channel = values.channel === undefined ? undefined : parseChannel(values.channel);
    if (channel !== undefined && values['dist-tag'] !== undefined) {
      throw new Error('--channel 与 --dist-tag 不能同时用');
    }
    if (channel === 'latest') requireLatestSource(packedMembers(directory));
    if (values['require-tag'] !== undefined) requireTag(values['require-tag']);
    await publishRelease(directory, {
      ...(channel === undefined ? {} : { channel }),
      distTag: values['dist-tag'],
      dryRun: values['dry-run'] === true,
      provenance: values.provenance === true,
    });
    return;
  }

  if (command === 'promote') {
    const directory = resolve(root, values.from ?? DEFAULT_OUTPUT);
    requireLatestSource(packedMembers(directory));
    await promoteRelease(directory, { dryRun: values['dry-run'] === true });
    return;
  }

  if (command === 'verify-installed') {
    await verifyInstalled({ root, directory: resolve(root, values.from ?? DEFAULT_OUTPUT) });
    return;
  }

  throw new Error(`不认识的命令 ${JSON.stringify(command)};可用:order | pack | verify-installed | publish | promote`);
}

if (isEntry(import.meta.url)) {
  await main().catch((error) => {
    console.error(`\nrelease: ${error.message}`);
    process.exitCode = 1;
  });
}
