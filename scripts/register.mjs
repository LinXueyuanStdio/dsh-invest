/**
 * 把本目录注册成 dsh profile 的插件(开发态)。
 *
 * 为什么先 `remove` 再 `add`:`add` 对已存在的行可能只是更新、也可能报错,取决于
 * 版本;而开发者真正想要的是「让 profile 指向我**现在**这份工作区」。先删再加
 * 让这件事与当前状态无关,重复跑也安全。删除失败是正常的(还没装过),所以忽略它。
 *
 * ## Desktop 用户的例外
 *
 * `desktop` profile 由 Electron 应用独占管理,命令行改它会被拒绝。那种情况必须走
 * 应用内的「插件」页 —— 这里只做提示,不替用户猜。
 * @module dsh-invest/scripts/register
 */

import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

/** profile 名(可用 DSH_PROFILE 覆盖)。 */
const PROFILE = process.env.DSH_PROFILE ?? 'web';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

/**
 * 跑一条 dsh 子命令。
 * @param args - 参数表。
 * @param options - `quiet` 为 true 时不回显 dsh 自己的输出。
 * @returns 退出码(命令不存在时为 undefined)。
 */
function dsh(args, { quiet = false } = {}) {
  try {
    execFileSync('dsh', args, { stdio: quiet ? 'ignore' : 'inherit' });
    return 0;
  } catch (error) {
    return typeof error.status === 'number' ? error.status : undefined;
  }
}

if (dsh(['--version'], { quiet: true }) === undefined) {
  console.error('[register] PATH 里找不到 dsh。请先安装 DeepSeek Harness,或把它的 bin 加进 PATH。');
  process.exit(1);
}

if (PROFILE === 'desktop') {
  console.error(
    '[register] desktop profile 由 Electron 应用独占管理,命令行改不了它。\n'
    + '  请改用应用内的「插件」页:添加插件 → 填本目录的绝对路径 → 安装 → 立即启用。',
  );
  process.exit(1);
}

// 第一次安装时 remove 必然失败 —— 那不是错误。
dsh(['plugin', '--profile', PROFILE, 'remove', pkg.name], { quiet: true });

const code = dsh(['plugin', '--profile', PROFILE, 'add', '.']);
if (code !== 0) {
  console.error(`[register] 注册失败(退出码 ${String(code)})。`);
  process.exit(code ?? 1);
}

console.log(
  `\n[register] 已把 ${pkg.name} 注册到 profile "${PROFILE}"。\n`
  + '  下一步:重启 dsh 让 host 半加载(host 半是 Node 模块,不随页面刷新重载):\n'
  + '    npm run dev:web\n'
  + '  然后打开启动时打印的带 token 的 URL。',
);
