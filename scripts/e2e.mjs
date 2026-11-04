/**
 * 真实 DSH Web 的端到端点击验证。
 *
 * 这个脚本回答 CI 的 vitest/verify 回答不了的问题：**用户在真的 DSH 页面里点，
 * 界面真的动吗？** 它启动一个隔离的 DSH_HOME + 临时工作区，把本仓库的两个包
 * 注册进 `web` profile（核心 + 腾讯数据源 + 自选），用**真实**的公开行情端点（`settings.json` 里的
 * `data-api.binance.vision`，走 settings → HostFeed → provider 的完整链路）
 * 启动 `dsh web --no-open`，再把带 token 的 URL 交给 Playwright。
 *
 * 为什么这样做：
 *  · DSH_HOME 隔离 —— 判据是“干净机器装出来能不能用”，不蹭开发机 profile；
 *  · 临时工作区 —— watchlist.json/settings.json 都在临时目录，测试不碰仓库；
 *  · 真实行情源 —— **需要公网**，价格与成交额随市场变化；断言只看“出现/消失/
 *    顺序/计数”，不绑定某一刻的具体数字；
 *  · Chrome 用 runner 自带的 `channel: 'chrome'`，不下载浏览器。
 *
 * @module scripts/e2e
 */

import { execFileSync, spawn } from 'node:child_process';
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORE_DIR = join(ROOT, 'packages', 'dsh-invest');
const PROVIDER_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-tencent-finance');
const BINANCE_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-binance');
const CCXT_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-ccxt');
const FMP_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-fmp');
const LONGBRIDGE_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-longbridge');
const PLUGIN_DIR = join(ROOT, 'packages', 'dsh-invest-watchlist');

/**
 * 子进程里的 `pnpm` 必须是**仓库钉的那个**（根 `package.json` 的 `packageManager`）。
 *
 * profile 的 `pnpm-workspace.yaml` 是 `packages: ['.']`：pnpm 11 允许直接
 * `pnpm add`，而 pnpm 8 会报 `ERR_PNPM_ADDING_TO_ROOT` 让 e2e 在「注册插件」
 * 这一步就死 —— 报错还指向 pnpm 的 workspace 规则，看不出是版本问题。
 * `dsh plugin add` 内部起的是 PATH 上的 pnpm，所以这里写一个 shim 把 PATH 前面占住。
 *
 * 用 `corepack pnpm@<钉住的版本>`：它在任何 cwd 下都解析到同一个版本，不读
 * profile 目录（那里没有 `packageManager`）。
 *
 * @param home - 本次运行的临时 DSH_HOME。
 * @returns 含 pnpm shim 的目录；没有 corepack 时返回 undefined（沿用 PATH）。
 */
async function pinnedPnpmDir(home) {
  if (process.platform === 'win32') return undefined;
  let version;
  try {
    const manifest = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
    version = String(manifest.packageManager ?? '').replace(/^pnpm@/u, '');
  } catch {
    return undefined;
  }
  if (version === '') return undefined;
  try {
    execFileSync('corepack', ['--version'], { stdio: 'ignore' });
  } catch {
    console.warn('[e2e] 没有 corepack:子进程沿用 PATH 上的 pnpm(版本不一致时 dsh plugin 可能失败)');
    return undefined;
  }
  const dir = join(home, 'bin');
  await mkdir(dir, { recursive: true });
  // 双引号包住路径:临时目录名里可能有空格。
  await writeFile(join(dir, 'pnpm'), `#!/bin/sh\nexec corepack pnpm@${version} "$@"\n`, { mode: 0o755 });
  return dir;
}

/** 本机/CI 的 dsh 命令是否存在。 */
function requireDsh() {
  try {
    execFileSync('dsh', ['--version'], { stdio: 'ignore' });
  } catch {
    throw new Error(
      'PATH 里找不到 `dsh`。请先 `npm i -g @deepseek-ai/dsh@next`（CI 的 e2e workflow 会装）。',
    );
  }
}

/** 跑一条命令，失败时抛出。 */
function run(command, args, options = {}) {
  console.log(`\n[e2e] $ ${command} ${args.join(' ')}`);
  execFileSync(command, args, {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
    ...options,
  });
}

/** 异步跑一条命令：行情服务与 DSH 都在本进程的事件循环里，不能用 execFileSync 阻塞。 */
function runAsync(command, args, options = {}) {
  console.log(`\n[e2e] $ ${command} ${args.join(' ')}`);
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd: ROOT,
      stdio: 'inherit',
      env: process.env,
      ...options,
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolveRun();
      else reject(new Error(`${command} 退出（code=${String(code)} signal=${String(signal)}）`));
    });
  });
}

/** 可选失败（remove 第一次安装时必然失败）。 */
function runOptional(command, args, options = {}) {
  try {
    execFileSync(command, args, { cwd: ROOT, stdio: 'ignore', env: process.env, ...options });
  } catch {
    /* 预期失败 */
  }
}

/** 启动 dsh web 并解析带 token 的 URL。 */
function startDsh({ home, workspace, pnpmDir }) {
  const child = spawn('dsh', ['web', '--no-open', '--port', '0'], {
    cwd: workspace,
    env: {
      ...process.env,
      HOME: home,
      DSH_HOME: home,
      DSH_INVEST_WORKSPACE: workspace,
      ...(pnpmDir === undefined ? {} : { PATH: `${pnpmDir}:${process.env.PATH ?? ''}` }),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  let settled = false;
  const url = new Promise((resolveUrl, reject) => {
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`dsh web 90 秒内没有打印 URL。输出:\n${output}`));
      }
    }, 90_000);
    const onData = (chunk) => {
      output += chunk.toString();
      const match = /http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/.exec(output);
      if (match !== null && !settled) {
        settled = true;
        clearTimeout(timer);
        resolveUrl(match[0]);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`dsh web 提前退出（${String(code)}）。输出:\n${output}`));
      }
    });
  });
  return { child, url, output: () => output };
}

/** 等进程退出（先 SIGTERM，再兜底 SIGKILL）。 */
async function stopChild(child) {
  if (child === undefined || child.exitCode !== null) return;
  child.kill('SIGTERM');
  const deadline = Date.now() + 8_000;
  while (child.exitCode === null && Date.now() < deadline) {
    await new Promise((resolveWait) => { setTimeout(resolveWait, 100); });
  }
  if (child.exitCode === null) child.kill('SIGKILL');
}

/** 主流程。 */
async function main() {
  requireDsh();
  const home = await mkdtemp(join(tmpdir(), 'dsh-invest-e2e-home-'));
  /*
   * 脚本化模型：给「需要 agent」的故事一条不依赖真实凭据的路径。
   * 只替换模型那一层（`DEEPSEEK_BASE_URL` 指到本地），会话、agent loop、
   * invest_action 与订单门都是真的。与真实凭据互斥 —— 有它就不复制凭据。
   */
  let scripted;
  if (process.env.DSH_E2E_SCRIPTED_MODEL === '1') {
    const { startScriptedModel } = await import('../e2e/scripted-model.mjs');
    scripted = await startScriptedModel({ log: (line) => { console.info(line); } });
    process.env.DEEPSEEK_BASE_URL = scripted.url;
    process.env.DEEPSEEK_API_KEY = 'scripted-key';
    console.info(`[e2e] 脚本化模型: ${scripted.url}`);
  }
  /*
   * 真实模型 e2e 需要宿主的模型凭据。默认**不**复制，保证干净机器/CI 的隔离；
   * 只有显式 `DSH_E2E_REUSE_CREDENTIALS=1` 才把本机凭据放进临时 HOME，退出即删。
   */
  if (process.env.DSH_E2E_REUSE_CREDENTIALS === '1' && scripted === undefined) {
    try {
      await copyFile(join(homedir(), '.dsh', '.credentials.yaml'), join(home, '.credentials.yaml'));
      console.info('[e2e] 已把本机模型凭据复制到临时 HOME（仅本次运行）');
    } catch {
      console.warn('[e2e] 读取本机模型凭据失败;真实模型用例会失败/跳过');
    }
  }
  // DSH 的默认工作区在 `<Documents>/deepseek-harness/default-workspace`。
  // 通过 profile patch 把 workspace-controller 的 documentsDirectory 指到临时目录；
  // 这样默认工作区自动创建且隔离，不需要用户手选工作区。
  const documents = join(home, 'documents');
  const workspace = join(documents, 'deepseek-harness', 'default-workspace');
  // 子进程（dsh → 它内部的 pnpm）用仓库钉的那个 pnpm，见 pinnedPnpmDir。
  const pnpmDir = await pinnedPnpmDir(home);
  if (pnpmDir !== undefined) console.info(`[e2e] 子进程 pnpm: ${pnpmDir}（corepack 按 packageManager 解析）`);
  let dsh;
  let exitCode = 1;
  try {
    await mkdir(join(workspace, '.dsh-invest'), { recursive: true });
    await writeFile(
      join(workspace, '.dsh-invest', 'settings.json'),
      `${JSON.stringify({
        ...(process.env.HTTP_PROXY ?? process.env.http_proxy) === undefined
          ? {}
          : { proxy: { enabled: true, url: process.env.HTTP_PROXY ?? process.env.http_proxy } },
        builtins: [
          {
            id: 'binance',
            label: 'Binance',
            baseUrl: 'https://data-api.binance.vision',
            enabled: true,
            proxy: { mode: 'none', url: '' },
          },
          {
            id: 'hyperliquid',
            label: 'Hyperliquid',
            baseUrl: 'https://api.hyperliquid.xyz',
            enabled: true,
            proxy: { mode: 'none', url: '' },
          },
        ],
      }, null, 2)}\n`,
      'utf8',
    );

    // 注册必须是“包目录”，不是仓库根（仓库根没有 dsh 元数据）。
    const env = {
      ...process.env,
      DSH_HOME: home,
      ...(pnpmDir === undefined ? {} : { PATH: `${pnpmDir}:${process.env.PATH ?? ''}` }),
    };
    runOptional('dsh', ['plugin', '--profile', 'web', 'remove', 'dsh-invest-watchlist'], { env });
    runOptional('dsh', ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-tencent-finance'], { env });
    runOptional('dsh', ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-binance'], { env });
    runOptional('dsh', ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-ccxt'], { env });
    runOptional('dsh', ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-fmp'], { env });
    runOptional('dsh', ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-longbridge'], { env });
    runOptional('dsh', ['plugin', '--profile', 'web', 'remove', 'dsh-invest'], { env });
    run('dsh', ['plugin', '--profile', 'web', 'add', CORE_DIR], { env });
    // 数据源插件只有 host 半:它必须比图表/自选的 e2e 先装进同一个 profile,
    // 否则 /sources 里没有 tencent,故事里的 tencent:600519 只会得到一行失败。
    run('dsh', ['plugin', '--profile', 'web', 'add', PROVIDER_DIR], { env });
    // Binance 也已经是应用插件:图表故事里的 BINANCE.HOST / 交易账户都靠它注册,
    // 不装的话核心只剩 coinbase / hyperliquid 两个内置源。
    run('dsh', ['plugin', '--profile', 'web', 'add', BINANCE_DIR], { env });
    // CCXT 插件:默认用 mock 模块(104 所本地可点),真实公网烟测用 DSH_E2E_REAL_CCXT=1。
    run('dsh', ['plugin', '--profile', 'web', 'add', CCXT_DIR], { env });
    // FMP 需要真实 Key(免费档即可):e2e/fmp 的故事走公网,没有 Key 会跳过。
    // Key 只经启动环境传给宿主,不写进 profile/设置文件。
    run('dsh', ['plugin', '--profile', 'web', 'add', FMP_DIR], { env });
    // 长桥:OAuth token 或 Legacy API Key 只经启动环境传给宿主,不写进 profile/设置文件。
    run('dsh', ['plugin', '--profile', 'web', 'add', LONGBRIDGE_DIR], { env });
    run('dsh', ['plugin', '--profile', 'web', 'add', PLUGIN_DIR], { env });
    // 覆盖 workspace-controller 的默认 Documents 位置；patch 替换整行 config。
    await writeFile(
      join(home, 'profiles', 'web', 'cordis.patch.yml'),
      `- id: workspace-controller\n  config:\n    documentsDirectory: ${JSON.stringify(documents)}\n    documentsLookupTimeoutMs: 10000\n`,
      'utf8',
    );

    if (process.env.DSH_E2E_REAL_CCXT !== '1') {
      const mock = join(ROOT, 'e2e', 'fixtures', 'mock-ccxt.mjs');
      process.env.DSH_INVEST_CCXT_MODULE = mock;
      console.info(`[e2e] CCXT mock: ${mock}`);
    } else {
      delete process.env.DSH_INVEST_CCXT_MODULE;
    }
    if ((process.env.FMP_API_KEY ?? '') === '') {
      console.warn('[e2e] 没有 FMP_API_KEY:e2e/fmp 的故事会被跳过(需要 Financial Modeling Prep 的 Key)');
    }
    if ((process.env.LONGBRIDGE_OAUTH_TOKEN ?? '') === ''
      && (process.env.LONGBRIDGE_ACCESS_TOKEN ?? '') === '') {
      console.warn('[e2e] 没有 LONGBRIDGE_OAUTH_TOKEN / LONGBRIDGE_ACCESS_TOKEN:e2e/longbridge 的故事会失败');
    }
    dsh = startDsh({ home, workspace, pnpmDir });
    const appUrl = await dsh.url;
    console.log(`\n[e2e] DSH: ${appUrl}`);
    console.log(`[e2e] workspace: ${workspace}`);

    const playwrightArgs = ['exec', 'playwright', 'test', '--config', join(ROOT, 'playwright.config.ts')];
    // 只跑某个目录（CI 的 watchlist workflow 用），不传则跑 e2e/ 下全部故事。
    if (process.env.DSH_E2E_PATH !== undefined && process.env.DSH_E2E_PATH !== '') {
      playwrightArgs.push(...process.env.DSH_E2E_PATH.split(',').map((one) => one.trim()).filter(Boolean));
    }
    if (process.env.DSH_E2E_GREP !== undefined && process.env.DSH_E2E_GREP !== '') {
      playwrightArgs.push('--grep', process.env.DSH_E2E_GREP);
    }
    await runAsync('pnpm', playwrightArgs, {
      cwd: ROOT,
      env: {
        ...process.env,
        DSH_E2E_URL: appUrl,
        DSH_E2E_WORKSPACE: workspace,
        DSH_E2E_RUN_ID: String(Date.now()),
      },
    });
    exitCode = 0;
  } catch (error) {
    console.error(`\n[e2e] 失败: ${error instanceof Error ? error.message : String(error)}`);
    if (dsh !== undefined) console.error(`\n[e2e] dsh 输出:\n${dsh.output()}`);
  } finally {
    await stopChild(dsh?.child);
    await scripted?.close();
    if (process.env.DSH_E2E_KEEP === '1') {
      console.log(`[e2e] 保留现场: home=${home} workspace=${workspace}`);
    } else {
      await rm(home, { recursive: true, force: true });
      await rm(workspace, { recursive: true, force: true });
    }
  }
  process.exitCode = exitCode;
}

await main();
