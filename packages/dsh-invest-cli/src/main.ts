import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { runVersion } from './commands.ts';

/**
 * CLI 与进程世界的接缝。全部从外部注入:用例因此不需要真终端、真环境变量、
 * 真工作目录,也不需要真宿主。
 */
export interface IO {
  stdout(s: string): void;
  stderr(s: string): void;
  env: NodeJS.ProcessEnv;
  cwd: string;
}

/**
 * `--help` / `-h` 的静态帮助。它**刻意不连宿主**:起来的宿主会拿湖写锁、
 * 跑账户采样,为一页帮助付出这个代价不划算。
 */
const USAGE = `用法: dsh-invest <command> [options]

  version              打印 CLI 版本
  --help, -h           打印这份帮助

其余命令(动作投影、list、doctor……)尚未实现。
`;

/**
 * 只解析第一个 token。返回值是进程退出码:stdout 只放结果,出错一律 stderr。
 * `version` 与 `--help` 永不 spawn;其余命令在后续任务里接上。
 */
export async function main(argv: readonly string[], io: IO): Promise<number> {
  const command = argv[0];

  if (command === 'version') return runVersion(io);
  if (command === '--help' || command === '-h') {
    io.stdout(USAGE);
    return 0;
  }

  io.stderr('尚未实现\n');
  return 2;
}

/**
 * 只有「本模块就是进程入口」时才执行 —— 否则 import 它的用例会去读 vitest 的
 * argv,把测试跑成一次 CLI 调用。用 realpath 比较,是因为全局安装后 bin 是
 * `node_modules/.bin` 下的符号链接,而 Node 解析主模块时已经把链接解开了。
 */
function startedAsProcessEntry(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (startedAsProcessEntry()) {
  void main(process.argv.slice(2), {
    stdout: (s) => {
      process.stdout.write(s);
    },
    stderr: (s) => {
      process.stderr.write(s);
    },
    env: process.env,
    cwd: process.cwd(),
  }).then((code) => {
    process.exitCode = code;
  });
}
