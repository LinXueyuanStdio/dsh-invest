/** 共享 DSH 的跨平台命令启动、地址解析与退出，供运行器和分步安装故事使用。 */
import { execFileSync, spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { resolveDshBin } from '../../packages/dsh-invest/scripts/dsh-bin.mjs';
import { redactToken } from './redact.mjs';

/** `dsh web` 从启动到打印带 token URL 的等待上限。 */
const DSH_URL_TIMEOUT_MS = 90_000;
/** 停子进程：先 SIGTERM，宽限期内没退再 SIGKILL。 */
const CHILD_STOP_TIMEOUT_MS = 8_000;
const CHILD_STOP_POLL_MS = 100;

/** Windows 上按 PATH/PATHEXT 找可执行文件；其它平台不需要。 */
function findOnPath(name) {
  if (process.platform !== 'win32') return undefined;
  const hasExtension = /\.[^\\/]+$/u.test(name);
  const extensions = hasExtension ? [''] : (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter((one) => one !== '');
  for (const dir of (process.env.PATH ?? '').split(delimiter).filter((one) => one !== '')) {
    for (const extension of extensions) {
      const candidate = join(dir, name + extension);
      try {
        if (statSync(candidate).isFile()) return candidate;
      } catch {
        // 这个目录里没有，试下一个。
      }
    }
  }
  return undefined;
}

/**
 * 把命令变成可以直接 spawn/execFileSync 的形态。
 *
 * Windows 上 npm 装的 CLI 是 `.cmd` 批处理，不经 shell 起不来；`.js` 入口
 * （DSH_BIN 可以指向它）交给同一个 node 跑，进程树里只剩真正的宿主进程。
 */
export function launchCommand(command, args) {
  if (/\.[cm]?js$/iu.test(command)) {
    return { command: process.execPath, args: [command, ...args], windowsVerbatimArguments: false };
  }
  if (process.platform !== 'win32') {
    return { command, args, windowsVerbatimArguments: false };
  }
  const resolved = command.includes('/') || command.includes('\\')
    ? command
    : findOnPath(command) ?? command;
  if (/\.(?:cmd|bat)$/iu.test(resolved)) {
    const line = [resolved, ...args].map((value) => `"${value.replaceAll('"', '\\"')}"`).join(' ');
    return {
      command: process.env.ComSpec ?? 'cmd.exe',
      args: ['/d', '/s', '/c', `"${line}"`],
      windowsVerbatimArguments: true,
    };
  }
  return { command: resolved, args, windowsVerbatimArguments: false };
}

export function run(command, args, options = {}) {
  console.log(`\n[e2e] $ ${command} ${args.join(' ')}`);
  const launch = launchCommand(command, args);
  execFileSync(launch.command, launch.args, {
    cwd: process.cwd(),
    stdio: 'inherit',
    env: process.env,
    windowsVerbatimArguments: launch.windowsVerbatimArguments,
    ...options,
  });
}

export function defaultWorkspace(documentsDir) {
  return join(documentsDir, 'deepseek-harness', 'default-workspace');
}

export function workspacePatch(documentsDir) {
  return `- id: workspace-controller\n  config:\n    documentsDirectory: ${JSON.stringify(documentsDir)}\n    documentsLookupTimeoutMs: 10000`;
}

/**
 * 宿主预览说明的确认版本（宿主 ui-settings-models 的 WELCOME_NOTICE_VERSION）。
 *
 * 写进隔离 profile 的 cordis.patch.yml 后首启不再弹说明。点击「继续」要求宿主
 * 当场保存配置，Windows runner 偶发保存失败，弹窗会一直挡住导航。
 */
export function welcomeNoticePatch() {
  return `- id: ui-settings-general\n  config:\n    welcomeNoticeVersion: '2026-09-28.1'`;
}

export async function packPlugin(cwd, destination, env) {
  const { name, version } = JSON.parse(await readFile(join(cwd, 'package.json'), 'utf8'));
  run('pnpm', ['pack', '--pack-destination', destination], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  return join(destination, `${name}-${version}.tgz`);
}

/** 启动 dsh web 并解析带 token 的 URL。 */
export function startDsh({ dshHome, workspace, pnpmDir, env = process.env, tls }) {
  const launch = launchCommand(resolveDshBin(env), ['web', '--no-open', '--port', '0',
    ...(tls ? ['--tls-cert', tls.cert, '--tls-key', tls.key] : [])]);
  const child = spawn(launch.command, launch.args, {
    cwd: workspace,
    env: {
      ...env,
      HOME: dshHome,
      ...(process.platform === 'win32' ? { USERPROFILE: dshHome } : {}),
      DSH_HOME: dshHome,
      DSH_INVEST_WORKSPACE: workspace,
      // 一拍 5 分钟太长：e2e 的每条用例都在等下一拍结算。
      DSH_INVEST_LAKE_TICK_MS: env['DSH_INVEST_LAKE_TICK_MS'] ?? '3000',
      // 第三方指标库用本地 fixture，官方指标从插件包读取。
      DSH_E2E_ALLOW_LOOPBACK_SOURCES: '1',
      ...(pnpmDir === undefined ? {} : { PATH: `${pnpmDir}${delimiter}${env.PATH ?? ''}` }),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsVerbatimArguments: launch.windowsVerbatimArguments,
  });
  let logText = '';
  let urlSettled = false;
  const url = new Promise((resolveUrl, reject) => {
    const timeout = setTimeout(() => {
      if (!urlSettled) {
        urlSettled = true;
        reject(new Error(`dsh web ${DSH_URL_TIMEOUT_MS / 1000} 秒内没有打印 URL。输出:\n${redactToken(logText)}`));
      }
    }, DSH_URL_TIMEOUT_MS);
    const onData = (chunk) => {
      logText += chunk.toString();
      const urlMatch = /https?:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/.exec(logText);
      if (urlMatch !== null && !urlSettled) {
        urlSettled = true;
        clearTimeout(timeout);
        resolveUrl(urlMatch[0]);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('exit', (code) => {
      if (!urlSettled) {
        urlSettled = true;
        clearTimeout(timeout);
        reject(new Error(`dsh web 提前退出（${String(code)}）。输出:\n${redactToken(logText)}`));
      }
    });
  });
  return { child, url, output: () => logText };
}

/** 等进程退出（POSIX 先 SIGTERM 再 SIGKILL；Windows 杀整棵进程树）。 */
export async function stopChild(child) {
  if (child === undefined) return;
  const gone = () => child.exitCode !== null || child.signalCode !== null;
  if (gone()) return;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      // 进程已经退出时 taskkill 也报错，下面的等待会立刻结束。
    }
  } else {
    child.kill('SIGTERM');
  }
  const deadline = Date.now() + CHILD_STOP_TIMEOUT_MS;
  while (!gone() && Date.now() < deadline) {
    await new Promise((resolveWait) => { setTimeout(resolveWait, CHILD_STOP_POLL_MS); });
  }
  if (!gone()) child.kill('SIGKILL');
}
