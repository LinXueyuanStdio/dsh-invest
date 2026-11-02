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
 *   node scripts/release.mjs publish   [--from dist/npm] [--dist-tag next] [--dry-run] [--provenance] [--require-tag v]
 *
 * 走 pnpm 时不要加 `--`:pnpm 会把 `--` 原样传进来。`pnpm run release:publish --dry-run`。
 */
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { capture, isEntry } from './release/process.mjs';
import { DEFAULT_OUTPUT, packRelease } from './release/pack.mjs';
import { planRelease } from './release/plan.mjs';
import { publishRelease } from './release/publish.mjs';
import { reportPlan } from './release/report.mjs';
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
    if (values['require-tag'] !== undefined) requireTag(values['require-tag']);
    await publishRelease(resolve(root, values.from ?? DEFAULT_OUTPUT), {
      distTag: values['dist-tag'],
      dryRun: values['dry-run'] === true,
      provenance: values.provenance === true,
    });
    return;
  }

  if (command === 'verify-installed') {
    await verifyInstalled({ root, directory: resolve(root, values.from ?? DEFAULT_OUTPUT) });
    return;
  }

  throw new Error(`不认识的命令 ${JSON.stringify(command)};可用:order | pack | verify-installed | publish`);
}

if (isEntry(import.meta.url)) {
  await main().catch((error) => {
    console.error(`\nrelease: ${error.message}`);
    process.exitCode = 1;
  });
}
