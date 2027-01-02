import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { resolveDshBin } from '../../packages/dsh-invest/scripts/dsh-bin.mjs';
import { launchCommand } from '../e2e/dsh-process.mjs';
import { loadLocalEnv } from '../e2e/local-env.mjs';
import { missingOf, SUITES, suiteIdOf, validateSuites } from '../e2e/suites.mjs';
import { capture, npmInstallCommand, pnpmCommand, runConcurrent } from './process.mjs';

function versionOf(bin, direct = false) {
  const { command, args, windowsVerbatimArguments } = direct
    ? { command: bin, args: ['--version'], windowsVerbatimArguments: false }
    : launchCommand(bin, ['--version']);
  try {
    return execFileSync(command, args, {
      encoding: 'utf8', stdio: 'pipe', windowsVerbatimArguments, timeout: 15000,
    }).trim();
  } catch {
    return undefined;
  }
}

// 包级 verify:pack 用 execFileSync('pnpm')，Windows 上不能直接执行 .cmd。
// 将同版本原生入口仅加入预检子进程的 PATH，不替换用户的全局安装。
async function prepareWindowsPnpm(root, env, list, command) {
  const { packageManager } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const version = /^pnpm@(\d+\.\d+\.\d+)/u.exec(packageManager)?.[1];
  if (!version) throw new Error('缺少锁定的 pnpm 版本');
  const installed = versionOf('pnpm', true);
  if (installed === version) return;
  const dir = join(root, '.tmp', 'release-preflight', 'pnpm-native');
  const native = /[\\/]pnpm\.exe$/iu.test(command) && versionOf(command, true) === version;
  const exe = native ? command : join(dir, 'node_modules', '@pnpm', 'exe', 'pnpm.exe');
  const bin = dirname(exe);
  if (versionOf(exe, true) !== version) {
    console.log(`为 Windows 打包检查准备 @pnpm/exe@${version}`);
    if (list) return;
    const [npm, ...prefix] = npmInstallCommand();
    await runConcurrent(npm, [...prefix, 'install', '--prefix', dir, '--no-audit', '--no-fund',
      '--ignore-scripts', '@pnpm/exe@' + version]);
    await runConcurrent(process.execPath, [join(bin, 'setup.js')]);
    if (versionOf(exe, true) !== version) throw new Error('无法启动已锁定版本的 pnpm.exe');
  }
  const key = Object.keys(env).find(key => key.toUpperCase() === 'PATH') ?? 'PATH';
  env[key] = (installed ? [bin, env[key]] : [env[key], bin]).join(delimiter);
}

async function localHost(root, list) {
  const version = readFileSync(join(root, 'scripts/e2e/dsh-version.txt'), 'utf8').trim();
  const dir = join(root, '.tmp', 'release-preflight', 'dsh-' + version);
  const local = join(dir, 'node_modules', '.bin', process.platform === 'win32' ? 'dsh.cmd' : 'dsh');
  for (const bin of [resolveDshBin(), local]) {
    if (versionOf(bin) === version) return bin;
  }
  console.log(`本机预检将单独安装 @deepseek-ai/dsh@${version} 到 ${dir}`);
  if (list) return;
  const [npm, ...prefix] = npmInstallCommand();
  await runConcurrent(npm, [...prefix, 'install', '--prefix', dir, '--no-audit', '--no-fund', '@deepseek-ai/dsh@' + version]);
  if (versionOf(local) !== version) throw new Error('本地 DSH 与云端版本不符');
  return local;
}

// 与云端共享发布计划、检查入口、安装探针和严格报告判据，不调用 publish 或覆盖正式打包目录。
export function preflightSteps({ channel, only }) {
  const full = channel === 'latest';
  const destination = '.tmp/release-preflight/' + channel;
  const args = ['--channel', channel];
  const steps = [['install', '--frozen-lockfile', '--prefer-offline']];
  if (full) steps.push(['node', '--test', 'scripts/e2e/upstream.test.mjs', 'scripts/e2e/runner.test.mjs']);
  steps.push(['run', 'check:all']);
  if (!only || only.some(name => name === 'dsh-invest' || name.startsWith('dsh-invest-app-'))) {
    steps.push(['node', 'scripts/release/check-app-compat.mjs']);
  }
  steps.push(
    ['node', 'scripts/release.mjs', 'pack', ...args, '--out', destination,
      ...(only ? ['--only', only.join(',')] : [])],
    ...['verify-installed', 'verify-mirror'].map(task =>
      ['node', 'scripts/release.mjs', task, ...args, '--from', destination]),
  );
  if (full) steps.push(['run', 'e2e:packed-install'], ['run', 'e2e:all', '--no-build']);
  return steps;
}

export async function preflight(root, plan, list) {
  const steps = preflightSteps(plan);
  const env = { ...process.env, CI: 'true' };
  const [command, ...prefix] = pnpmCommand();
  for (const args of steps) console.log(...(args[0] === 'node' ? args : ['pnpm', ...args]));
  if (plan.channel === 'latest') {
    const credentials = { ...env };
    await loadLocalEnv(root, credentials);
    const files = validateSuites();
    const missing = SUITES.filter(suite => missingOf(suite, credentials).length)
      .map(suite => suiteIdOf(suite.path) + ' 缺 ' + missingOf(suite, credentials).join(', '));
    console.log(`本机 ${process.platform}，${SUITES.length} 套件，${files.length} 个文件`);
    if (missing.length) throw new Error(missing.join('\n'));
    if (list) await localHost(root, true);
  }
  if (list) {
    if (process.platform === 'win32') await prepareWindowsPnpm(root, env, true, command);
    return;
  }
  const git = (...args) => capture('git', args, { cwd: root });
  const sha = git('rev-parse', 'HEAD');
  function checkSource() {
    if (git('status', '--porcelain') || git('rev-parse', 'HEAD') !== sha) {
      throw new Error('请在干净的目标提交上运行发布预检，期间不要更改源码或切换提交');
    }
  }
  checkSource();
  if (process.platform === 'win32') await prepareWindowsPnpm(root, env, false, command);
  if (plan.channel === 'latest') {
    env.DSH_BIN = await localHost(root, false);
    env.LONGBRIDGE_E2E_ACCOUNT = '1';
  }
  for (const args of steps) {
    const [bin, ...argv] = args[0] === 'node' ? [process.execPath, ...args.slice(1)] : [command, ...prefix, ...args];
    await runConcurrent(bin, argv, { cwd: root, env });
  }
  checkSource();
  console.log(`本机预检通过，verified_sha=${sha}`);
}
