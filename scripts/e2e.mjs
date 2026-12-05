/**
 * 真实 DSH Web 的端到端点击验证。
 *
 * 这个脚本回答 CI 的 vitest/verify 回答不了的问题：**用户在真的 DSH 页面里点，
 * 界面真的动吗？** 它启动一个隔离的 DSH_HOME + 临时工作区，把本仓库要测的包
 * 注册进 `web` profile（核心 + 各 provider + 各页面插件），用**真实**的公开行情端点（`settings.json` 里的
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
import { copyFile, mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveDshBin } from '../packages/dsh-invest/scripts/dsh-bin.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** `dsh web` 从启动到打印带 token URL 的等待上限。 */
const DSH_URL_TIMEOUT_MS = 90_000;
/** 停子进程：先 SIGTERM，宽限期内没退再 SIGKILL。 */
const CHILD_STOP_TIMEOUT_MS = 8_000;
const CHILD_STOP_POLL_MS = 100;
/** 产物目录只留最近几次；mtime 在窗口内视作另一个会话仍在写。 */
const ARTIFACT_KEEP_RUNS = 3;
const ARTIFACT_BUSY_WINDOW_MS = 10 * 60_000;

/** 读仓库根的 `.env`（已 gitignore）：只把键值放进本次 e2e 的环境，不打印值。 */
async function loadLocalEnv() {
  // 需要验证「没有 Token」的分支时，显式关掉 .env 注入，让启动环境决定。
  if (process.env.DSH_E2E_DISABLE_DOTENV === '1') return [];
  const envFile = join(ROOT, '.env');
  let rawEnv;
  try {
    rawEnv = await readFile(envFile, 'utf8');
  } catch {
    return [];
  }
  const loadedKeys = [];
  for (const rawLine of rawEnv.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const assignment = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/u.exec(line);
    if (assignment === null) continue;
    const key = assignment[1];
    // e2e 自己的控制变量留给命令行；进程必需变量也不让 .env 误覆盖。
    if (key.startsWith('DSH_E2E_')) continue;
    if (['PATH', 'HOME', 'SHELL', 'USER', 'LOGNAME', 'NODE_OPTIONS', 'LD_PRELOAD'].includes(key)) continue;
    let value = assignment[2].trim();
    if ((value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (value === '') continue;
    // 工作区 `.env` 的优先级高于启动环境；空值不覆盖已有值。
    process.env[key] = value;
    loadedKeys.push(key);
  }
  return loadedKeys;
}

const loadedEnvKeys = await loadLocalEnv();
if (loadedEnvKeys.length > 0) {
  console.log(`[e2e] 已载入仓库 .env 的 ${loadedEnvKeys.length} 个变量（值不打印）`);
}

/**
 * 这次跑哪一个 dsh。默认 PATH 上的 `dsh`；`DSH_BIN` 可以指向桌面内置包或
 * 源码 checkout，避免「本地 rc.3、e2e 却用 rc.2」这种版本错位。
 */
const dshBin = resolveDshBin();
const WORKBENCH_DIR = join(ROOT, 'apps', 'dsh-invest-workbench');
const CORE_DIR = join(ROOT, 'packages', 'dsh-invest');
const PINE_DIR = join(ROOT, 'packages', 'dsh-invest-pine');
const TENCENT_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-tencent-finance');
const TDX_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-tdx');
const BINANCE_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-binance');
const CCXT_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-ccxt');
// 预测市场:Polymarket 的事件合约(只读)。目录按 24h 成交额取前几页,故事里
// 用目录返回的第一行反查 ticker,所以不绑定某个具体事件。
const POLYMARKET_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-polymarket');
const FMP_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-fmp');
const LONGBRIDGE_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-longbridge');
// A 股行情与基本面:TuShare(需要 TUSHARE_TOKEN;没配时 e2e/integrations 里那条故事自己跳过)。
const TUSHARE_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-tushare');
// 全球多市场:Infoway(需要 INFOWAY_API_KEY;免费档即可,没配时那条故事自己跳过)。
const INFOWAY_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-infoway');
// 通用加密资讯/资料：和后端 provider 一起装，e2e 才能点到真实回退链。
// 美股/港股/A 股分钟线:Yahoo(免 Key,非官方接口)。
const YAHOO_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-yahoo');
// 美股分钟线:Polygon(需 POLYGON_API_KEY;没配时故事自己跳过)。
const POLYGON_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-polygon');
// 美股分钟线:Twelve Data(需 TWELVEDATA_API_KEY;没配时故事自己跳过)。
const TWELVEDATA_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-twelvedata');
// 美股分钟线:Alpaca(需 APCA_API_KEY_ID / APCA_API_SECRET_KEY;没配时故事自己跳过)。
const ALPACA_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-alpaca');
// 美股分钟线:Tiingo(需 TIINGO_API_KEY;没配时故事自己跳过)。
const TIINGO_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-tiingo');
// 美股目录/报价/简况/新闻:Finnhub(需 FINNHUB_API_KEY;没配时故事自己跳过)。
const FINNHUB_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-finnhub');
// 港美A 分钟线:Futu(需要本机 FutuOpenD;没有时故事自己跳过)。
const FUTU_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-futu');
const COINDESK_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-coindesk');
const THEBLOCK_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-theblock');
const COINGECKO_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-coingecko');
// 三个「场内 ETF」源:东财(全市场)、上交所、深交所(e2e/integrations 里各有一条故事)。
const EASTMONEY_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-eastmoney');
const SSE_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-sse');
const SZSE_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-szse');
const WATCHLIST_DIR = join(ROOT, 'packages', 'dsh-invest-watchlist');
const ASSET_DIR = join(ROOT, 'packages', 'dsh-invest-asset');
const MARKET_DIR = join(ROOT, 'packages', 'dsh-invest-market');
const SINA_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-sina');
// A 股人气热榜:首页「热榜」tab 的同花顺 dataset(`ths:hot-list`)。
const THS_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-ths');
// 中证/国证官方成分：行情页成分 tab 的回退来源。
const CNINDEX_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-cnindex');
// 指数相关 ETF 的 tracking-fund 反向表（需要 LIXINGER_TOKEN；没配时那条故事自己跳过）。
const LIXINGER_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-lixinger');
// 首页与 Viben:首页默认进开箱装,但它的内容全部来自 provider;e2e 两个都装,
// 上游用 `e2e/fixtures/mock-viben.mjs`(登录 / 动态 / 榜单都是真的 HTTP)。
const HOME_DIR = join(ROOT, 'packages', 'dsh-invest-home');
// 「我的」收口页与它的首个二级页插件:二级页的页头/返回键样式由这两包装出来。
const ME_DIR = join(ROOT, 'packages', 'dsh-invest-me');
const SCHEDULE_DIR = join(ROOT, 'packages', 'dsh-invest-schedule');
const VIBEN_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-viben');
// Token Plan:本机账户代理 + 宿主模型选择器;上游在下面用本地替身。
const TOKEN_PLAN_DIR = join(ROOT, 'packages', 'dsh-invest-ai');

/**
 * 给子进程准备一个 `pnpm`，让它用**启动本脚本的那个**。
 *
 * profile 的 `pnpm-workspace.yaml` 是 `packages: ['.']`：pnpm 11 允许直接
 * `pnpm add`，pnpm 8 会报 `ERR_PNPM_ADDING_TO_ROOT` 让 e2e 在「注册插件」那一步
 * 就死。它不是"机器上有没有 11"的问题 —— 这台机器上就同时有（harness 的
 * 11.8.0 与 brew 的 8.7.6），**PATH 决定谁赢**。
 *
 * `dsh plugin add` 内部起的是 PATH 上的 pnpm，所以不能指望它跟启动脚本一致。
 * 这里按优先级写一个 shim 放进临时 DSH_HOME 的 bin，把 PATH 前面占住：
 *
 *   1. `npm_execpath` —— `pnpm run` 一定会设，它就是启动本脚本的那个 pnpm；
 *   2. `corepack pnpm@<packageManager>` —— 没有 `npm_execpath` 时（直接
 *      `node scripts/e2e.mjs`）按仓库钉的版本解析；
 *   3. 都没有就沿用 PATH，并告警一句 —— 别让版本问题装成"插件注册失败"。
 *
 * @param dshHome - 本次运行的临时 DSH_HOME。
 * @returns 含 pnpm shim 的目录；三个来源都不可用时返回 undefined。
 */
async function pinnedPnpmDir(dshHome) {
  if (process.platform === 'win32') return undefined;

  /** 跑一下候选、回读版本；拿不到就返回空串。 */
  const readVersion = (command, args) => {
    try {
      return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return '';
    }
  };

  /** 仓库钉的版本（`packageManager`）。 */
  let pinnedVersion = '';
  try {
    const rootManifest = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
    pinnedVersion = String(rootManifest.packageManager ?? '').replace(/^pnpm@/u, '');
  } catch {
    /* 读不到就按"没有钉版本"处理 */
  }

  /*
   * 候选按「离仓库的约定有多近」排：
   *   1. 启动本脚本的那个 pnpm —— 同一个包管理器；
   *   2. corepack 按 packageManager 解析 —— 与启动者无关。
   * 谁**真的报出钉的版本**就用谁；都不是就退回 PATH，并说明风险。
   */
  const candidates = [];
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath !== undefined && npmExecPath !== '') {
    const execPathIsScript = /\.[cm]?js$/u.test(npmExecPath);
    candidates.push({
      label: '启动本脚本的那个',
      shim: execPathIsScript
        ? `#!/bin/sh\nexec "${process.execPath}" "${npmExecPath}" "$@"\n`
        : `#!/bin/sh\nexec "${npmExecPath}" "$@"\n`,
      version: execPathIsScript ? readVersion(process.execPath, [npmExecPath, '--version']) : readVersion(npmExecPath, ['--version']),
    });
  }
  if (pinnedVersion !== '') {
    candidates.push({
      label: `corepack 按 packageManager 解析 ${pinnedVersion}`,
      shim: `#!/bin/sh\nexec corepack pnpm@${pinnedVersion} "$@"\n`,
      version: readVersion('corepack', ['pnpm@' + pinnedVersion, '--version']),
    });
  }

  const runnable = candidates.filter((candidate) => candidate.version !== '');
  if (runnable.length > 0) {
    const chosenPnpm = runnable.find((candidate) => pinnedVersion === '' || candidate.version === pinnedVersion) ?? runnable[0];
    const shimDir = join(dshHome, 'bin');
    await mkdir(shimDir, { recursive: true });
    await writeFile(join(shimDir, 'pnpm'), chosenPnpm.shim, { mode: 0o755 });
    const versionNote = pinnedVersion !== '' && chosenPnpm.version !== pinnedVersion
      ? `；仓库钉的是 ${pinnedVersion}，不一致时 dsh plugin add 可能失败`
      : '';
    console.info(`[e2e] 子进程 pnpm: ${chosenPnpm.version}（${chosenPnpm.label}${versionNote}）`);
    return shimDir;
  }

  console.warn('[e2e] 拿不到可用的 pnpm：子进程沿用 PATH；'
    + '版本不是 11.x 时 `dsh plugin add` 会以 ERR_PNPM_ADDING_TO_ROOT 失败。');
  return undefined;
}

/** 本机/CI 的 dsh 命令是否存在。 */
function requireDsh() {
  try {
    return execFileSync(dshBin, ['--version'], { encoding: 'utf8' }).trim();
  } catch {
    throw new Error(
      `找不到可执行的 dsh：${dshBin}。用 DSH_BIN 指定路径，或先 \`npm i -g @deepseek-ai/dsh@next\`（CI 的 e2e workflow 会装）。`,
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

/** 异步跑一条命令：mock 上游的 HTTP 服务跑在本进程的事件循环里，不能用 execFileSync 阻塞。 */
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
function startDsh({ dshHome, workspace, pnpmDir }) {
  const child = spawn(dshBin, ['web', '--no-open', '--port', '0'], {
    cwd: workspace,
    env: {
      ...process.env,
      HOME: dshHome,
      DSH_HOME: dshHome,
      DSH_INVEST_WORKSPACE: workspace,
      // 一拍 5 分钟太长：e2e 的每条用例都在等下一拍结算。
      DSH_INVEST_LAKE_TICK_MS: process.env['DSH_INVEST_LAKE_TICK_MS'] ?? '3000',
      ...(pnpmDir === undefined ? {} : { PATH: `${pnpmDir}:${process.env.PATH ?? ''}` }),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logText = '';
  let urlSettled = false;
  const url = new Promise((resolveUrl, reject) => {
    const timeout = setTimeout(() => {
      if (!urlSettled) {
        urlSettled = true;
        reject(new Error(`dsh web ${DSH_URL_TIMEOUT_MS / 1000} 秒内没有打印 URL。输出:\n${logText}`));
      }
    }, DSH_URL_TIMEOUT_MS);
    const onData = (chunk) => {
      logText += chunk.toString();
      const urlMatch = /http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/.exec(logText);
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
        reject(new Error(`dsh web 提前退出（${String(code)}）。输出:\n${logText}`));
      }
    });
  });
  return { child, url, output: () => logText };
}

/** 等进程退出（先 SIGTERM，再兜底 SIGKILL）。 */
async function stopChild(child) {
  if (child === undefined || child.exitCode !== null) return;
  child.kill('SIGTERM');
  const deadline = Date.now() + CHILD_STOP_TIMEOUT_MS;
  while (child.exitCode === null && Date.now() < deadline) {
    await new Promise((resolveWait) => { setTimeout(resolveWait, CHILD_STOP_POLL_MS); });
  }
  if (child.exitCode === null) child.kill('SIGKILL');
}

/**
 * `artifacts/e2e/results-*` 每跑一次新增一个，trace 会连行情响应体一起录（GB 级）。
 * 只留最近三次；十分钟内还在写的目录不碰（另一个会话可能正在跑）。
 */
async function pruneArtifactRuns(keepRuns = ARTIFACT_KEEP_RUNS) {
  const artifactDir = join(ROOT, 'artifacts', 'e2e');
  let entryNames;
  try {
    entryNames = await readdir(artifactDir);
  } catch {
    return 0;
  }
  const runDirs = [];
  for (const entryName of entryNames) {
    // 不带后缀的 `results` 是 playwright.config.ts 的默认 outputDir，每次都用它。
    if (!entryName.startsWith('results-')) continue;
    const fullPath = join(artifactDir, entryName);
    const stats = await stat(fullPath).catch(() => undefined);
    if (stats?.isDirectory() !== true) continue;
    if (Date.now() - stats.mtimeMs < ARTIFACT_BUSY_WINDOW_MS) continue;
    runDirs.push({ fullPath, mtime: stats.mtimeMs });
  }
  runDirs.sort((a, b) => b.mtime - a.mtime);
  const expiredRuns = runDirs.slice(keepRuns);
  for (const runDir of expiredRuns) await rm(runDir.fullPath, { recursive: true, force: true });
  return expiredRuns.length;
}

/** 主流程。 */
async function main() {
  const dshVersion = requireDsh();
  console.info(`[e2e] dsh: ${dshBin} (${dshVersion})`);
  const prunedRuns = await pruneArtifactRuns();
  if (prunedRuns > 0) console.info(`[e2e] 已清理 ${prunedRuns} 个旧产物目录（保留最近 ${ARTIFACT_KEEP_RUNS} 次）`);
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-invest-e2e-home-'));
  /*
   * 脚本化模型：给「需要 agent」的故事一条不依赖真实凭据的路径。
   * 只替换模型那一层（`DEEPSEEK_BASE_URL` 指到本地），会话、agent loop、
   * invest_action 与订单门都是真的。与真实凭据互斥 —— 有它就不复制凭据。
   */
  let scriptedModel;
  if (process.env.DSH_E2E_SCRIPTED_MODEL === '1') {
    const { startScriptedModel } = await import('../e2e/fixtures/scripted-model.mjs');
    scriptedModel = await startScriptedModel({ log: (line) => { console.info(line); } });
    process.env.DEEPSEEK_BASE_URL = scriptedModel.url;
    process.env.DEEPSEEK_API_KEY = 'scripted-key';
    console.info(`[e2e] 脚本化模型: ${scriptedModel.url}`);
  }
  /*
   * 真实模型 e2e 需要宿主的模型凭据。默认**不**复制，保证干净机器/CI 的隔离；
   * 只有显式 `DSH_E2E_REUSE_CREDENTIALS=1` 才把本机凭据放进临时 HOME，退出即删。
   */
  if (process.env.DSH_E2E_REUSE_CREDENTIALS === '1' && scriptedModel === undefined) {
    try {
      await copyFile(join(homedir(), '.dsh', '.credentials.yaml'), join(dshHome, '.credentials.yaml'));
      console.info('[e2e] 已把本机模型凭据复制到临时 HOME（仅本次运行）');
    } catch {
      console.warn('[e2e] 读取本机模型凭据失败;真实模型用例会失败/跳过');
    }
  }
  // DSH 的默认工作区在 `<Documents>/deepseek-harness/default-workspace`。
  // 通过 profile patch 把 workspace-controller 的 documentsDirectory 指到临时目录；
  // 这样默认工作区自动创建且隔离，不需要用户手选工作区。
  const documentsDir = join(dshHome, 'documents');
  const workspace = join(documentsDir, 'deepseek-harness', 'default-workspace');
  // 子进程（dsh → 它内部的 pnpm）用仓库钉的那个 pnpm，见 pinnedPnpmDir。
  const pnpmDir = await pinnedPnpmDir(dshHome);

  /*
   * Viben 上游:默认起本地替身(真实 HTTP,但是固定的演示数据);想打真实部署时
   * 用 `DSH_E2E_VIBEN_BASE_URL` 覆盖,替身就不启动。
   */
  let vibenMock;
  const vibenOverrideUrl = process.env.DSH_E2E_VIBEN_BASE_URL;
  if (vibenOverrideUrl === undefined || vibenOverrideUrl === '') {
    const { startMockViben } = await import('../e2e/fixtures/mock-viben.mjs');
    vibenMock = await startMockViben();
    process.env.DSH_E2E_VIBEN_BASE_URL = vibenMock.url;
    console.info(`[e2e] mock Viben: ${vibenMock.url}(登录 ${'demo@viben.test'} / viben)`);
  }

  /*
   * Token Plan 上游:本地 new-api 替身,故事不打真实站点。profile patch 把插件的
   * baseUrl 指到它;想打真实部署时用 DSH_E2E_TOKEN_PLAN_BASE_URL 覆盖。
   */
  let tokenPlanMock;
  const tokenPlanOverrideUrl = process.env.DSH_E2E_TOKEN_PLAN_BASE_URL;
  if (tokenPlanOverrideUrl === undefined || tokenPlanOverrideUrl === '') {
    const { startTokenPlan } = await import('../e2e/fixtures/mock-token-plan.mjs');
    tokenPlanMock = await startTokenPlan();
    process.env.DSH_E2E_TOKEN_PLAN_BASE_URL = tokenPlanMock.url;
    console.info(`[e2e] mock Token Plan: ${tokenPlanMock.url}`);
  }

  /*
   * TuShare 上游替身：只把 token === 'e2e' 的请求换成固定指数估值；
   * 真实 Token 原样转发，e2e/integrations 的真实故事不受影响。
   */
  let tushareMock;
  const tushareOverrideUrl = process.env.DSH_E2E_TUSHARE_BASE_URL;
  if (tushareOverrideUrl === undefined || tushareOverrideUrl === '') {
    const { startMockTushare } = await import('../e2e/fixtures/mock-tushare.mjs');
    tushareMock = await startMockTushare();
    process.env.TUSHARE_ORIGIN = tushareMock.url;
    process.env.DSH_E2E_TUSHARE_MOCK = '1';
    console.info(`[e2e] mock TuShare: ${tushareMock.url}`);
  } else {
    process.env.TUSHARE_ORIGIN = tushareOverrideUrl;
  }
  /*
   * 东财 push2his 替身：只把 600519 的当天分时（trends2）换成固定响应，其余
   * 原样转发真实上游。`EASTMONEY_TRENDS_ORIGIN` 是 provider 侧留的接缝；想打
   * 真实端点时用 `DSH_E2E_EASTMONEY_TRENDS_ORIGIN` 覆盖，替身就不启动。
   */
  let eastmoneyMock;
  const eastmoneyOverrideUrl = process.env.DSH_E2E_EASTMONEY_TRENDS_ORIGIN;
  if (eastmoneyOverrideUrl === undefined || eastmoneyOverrideUrl === '') {
    const { startMockEastmoney } = await import('../e2e/fixtures/mock-eastmoney.mjs');
    eastmoneyMock = await startMockEastmoney();
    process.env.EASTMONEY_TRENDS_ORIGIN = eastmoneyMock.url;
    console.info(`[e2e] mock Eastmoney trends: ${eastmoneyMock.url}`);
  } else {
    process.env.EASTMONEY_TRENDS_ORIGIN = eastmoneyOverrideUrl;
  }

  let dshProcess;
  let exitCode = 1;
  try {
    await mkdir(join(workspace, '.dsh', 'invest'), { recursive: true });
    await writeFile(
      join(workspace, '.dsh', 'invest', 'settings.json'),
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
      DSH_HOME: dshHome,
      ...(pnpmDir === undefined ? {} : { PATH: `${pnpmDir}:${process.env.PATH ?? ''}` }),
    };
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-market'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-asset'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-viben'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-ai'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-home'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-watchlist'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-tencent-finance'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-tdx'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-binance'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-ccxt'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-polymarket'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-fmp'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-longbridge'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-futu'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-tiingo'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-finnhub'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-alpaca'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-twelvedata'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-polygon'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-yahoo'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-coindesk'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-theblock'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-coingecko'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-eastmoney'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-sse'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-szse'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-sina'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-ths'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-lixinger'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-tushare'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-provider-infoway'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest-pine'], { env });
    runOptional(dshBin, ['plugin', '--profile', 'web', 'remove', 'dsh-invest'], { env });
    /*
     * 文档配图拍的是用户真实装法：只装 workbench，核心与各 provider 由它的依赖闭包
     * 带进来。单独跑其它套件时仍按下面的细粒度清单装，免得工作台把没凭据的源也拉进来。
     */
    const docsRun = (process.env.DSH_E2E_PATH ?? '').split(',').some((entry) => entry.trim().includes('e2e/docs'));
    if (docsRun) {
      run(dshBin, ['plugin', '--profile', 'web', 'add', WORKBENCH_DIR], { env });
    } else {
    run(dshBin, ['plugin', '--profile', 'web', 'add', CORE_DIR], { env });
    // Pine 引擎是图表脚本/编辑器故事的前置:没有它 validateScript 只会回 engine-missing。
    run(dshBin, ['plugin', '--profile', 'web', 'add', PINE_DIR], { env });
    // 数据源插件只有 host 半:它必须比图表/自选的 e2e 先装进同一个 profile,
    // 否则 /sources 里没有 tencent,故事里的 tencent:600519 只会得到一行失败。
    run(dshBin, ['plugin', '--profile', 'web', 'add', TENCENT_DIR], { env });
    // TDX 会作为 A 股日线的候选源参与换源；只在跑它自己的故事时装，别改变其它套件的选源。
    const wantsTdx = (process.env.DSH_E2E_PATH ?? '').includes('provider-tdx')
      || process.env.DSH_E2E_TDX === '1';
    if (wantsTdx) run(dshBin, ['plugin', '--profile', 'web', 'add', TDX_DIR], { env });
    // Binance 也已经是应用插件:图表故事里的 BINANCE / 交易账户都靠它注册,
    // 不装的话核心只剩 coinbase / hyperliquid 两个内置源。
    run(dshBin, ['plugin', '--profile', 'web', 'add', BINANCE_DIR], { env });
    // CCXT 插件:默认用 mock 模块(104 所本地可点),真实公网烟测用 DSH_E2E_REAL_CCXT=1。
    run(dshBin, ['plugin', '--profile', 'web', 'add', CCXT_DIR], { env });
    // 预测市场:Polymarket 的公开 REST(Gamma + CLOB),不需要 Key。
    run(dshBin, ['plugin', '--profile', 'web', 'add', POLYMARKET_DIR], { env });
    // FMP 需要真实 Key(免费档即可):e2e/integrations/dsh-invest-provider-fmp 的故事走公网,没有 Key 会跳过。
    // Key 只经启动环境传给宿主,不写进 profile/设置文件。
    run(dshBin, ['plugin', '--profile', 'web', 'add', FMP_DIR], { env });
    // 长桥:OAuth token 或 Legacy API Key 只经启动环境传给宿主,不写进 profile/设置文件。
    // 没有凭据就不装:它的 native 包在 Linux 上缺二进制(4.5.0 只发了 darwin/win32),
    // 装进 profile 会让宿主在加载插件时整个起不来;对应套件本来也会被 plan 跳过。
    const hasLongbridge =
      ((process.env.LONGBRIDGE_OAUTH_TOKEN ?? '') !== '' && (process.env.LONGBRIDGE_CLIENT_ID ?? '') !== '')
      || (process.env.LONGBRIDGE_ACCESS_TOKEN ?? '') !== '';
    if (hasLongbridge) {
      run(dshBin, ['plugin', '--profile', 'web', 'add', LONGBRIDGE_DIR], { env });
    }
    // TuShare:Token 只经启动环境传给宿主,不写进 profile/设置文件。
    run(dshBin, ['plugin', '--profile', 'web', 'add', TUSHARE_DIR], { env });
    // Infoway:API Key 只经启动环境传给宿主(INFOWAY_API_KEY),不写进 profile/设置文件。
    run(dshBin, ['plugin', '--profile', 'web', 'add', INFOWAY_DIR], { env });
    // 通用加密资讯/资料:CoinDesk/The Block 走 RSS，CoinGecko 走公共 API；无需 Key。
    // Yahoo:免 Key 的三市场分钟线;故事只断言数据路由,它没有目录面。
    run(dshBin, ['plugin', '--profile', 'web', 'add', YAHOO_DIR], { env });
    run(dshBin, ['plugin', '--profile', 'web', 'add', POLYGON_DIR], { env });
    run(dshBin, ['plugin', '--profile', 'web', 'add', TWELVEDATA_DIR], { env });
    run(dshBin, ['plugin', '--profile', 'web', 'add', ALPACA_DIR], { env });
    run(dshBin, ['plugin', '--profile', 'web', 'add', TIINGO_DIR], { env });
    // Finnhub 免费档也有目录/报价/简况/新闻与四个 dataset（K 线是付费档）。
    run(dshBin, ['plugin', '--profile', 'web', 'add', FINNHUB_DIR], { env });
    run(dshBin, ['plugin', '--profile', 'web', 'add', FUTU_DIR], { env });
    run(dshBin, ['plugin', '--profile', 'web', 'add', COINDESK_DIR], { env });
    run(dshBin, ['plugin', '--profile', 'web', 'add', THEBLOCK_DIR], { env });
    run(dshBin, ['plugin', '--profile', 'web', 'add', COINGECKO_DIR], { env });
    // 场内 ETF 的三个源:目录来自交易所/东财的公开端点。
    run(dshBin, ['plugin', '--profile', 'web', 'add', EASTMONEY_DIR], { env });
    run(dshBin, ['plugin', '--profile', 'web', 'add', SSE_DIR], { env });
    run(dshBin, ['plugin', '--profile', 'web', 'add', SZSE_DIR], { env });
    run(dshBin, ['plugin', '--profile', 'web', 'add', WATCHLIST_DIR], { env });
    // 资产页:只读核心的组合派生视图,不依赖任何数据源/凭据。
    run(dshBin, ['plugin', '--profile', 'web', 'add', ASSET_DIR], { env });
    // 中证/国证官方成分：详情页成分 tab 的回退来源。
    run(dshBin, ['plugin', '--profile', 'web', 'add', CNINDEX_DIR], { env });
    // 指数相关 ETF 是理杏仁的 dataset；不装它，「相关 ETF」tab 只会得到一行失败。
    run(dshBin, ['plugin', '--profile', 'web', 'add', LIXINGER_DIR], { env });
    // 新浪全球行情:行情页与首页「全球机会」卡都消费 `sina:global`。
    run(dshBin, ['plugin', '--profile', 'web', 'add', SINA_DIR], { env });
    // 同花顺热榜:首页「热榜」tab 的 `ths:hot-list`;不装的话那一块只有「不可用」。
    run(dshBin, ['plugin', '--profile', 'web', 'add', THS_DIR], { env });
    // 行情页:消费 sina/tencent/eastmoney 的 dataset;注册它自己。
    run(dshBin, ['plugin', '--profile', 'web', 'add', MARKET_DIR], { env });
    // 首页:默认落点;本身没有数据,内容是下游注入的 tab。
    run(dshBin, ['plugin', '--profile', 'web', 'add', HOME_DIR], { env });
    // 「我的」:一级 nav 的收口页;schedule 往它注入条目与二级页。
    run(dshBin, ['plugin', '--profile', 'web', 'add', ME_DIR], { env });
    run(dshBin, ['plugin', '--profile', 'web', 'add', SCHEDULE_DIR], { env });
    // Viben:注入登录协议与四个 tab;`baseUrl` 在下面的 profile patch 里指向替身。
    run(dshBin, ['plugin', '--profile', 'web', 'add', VIBEN_DIR], { env });
    // Token Plan:未登录时只有「我的」一行;登录后模型进宿主选择器。
    run(dshBin, ['plugin', '--profile', 'web', 'add', TOKEN_PLAN_DIR], { env });
    }
    // 覆盖 workspace-controller 的默认 Documents 位置；patch 替换整行 config。
    const patchRows = [
      `- id: workspace-controller\n  config:\n    documentsDirectory: ${JSON.stringify(documentsDir)}\n    documentsLookupTimeoutMs: 10000`,
      ...(process.env.DSH_E2E_VIBEN_BASE_URL === undefined || process.env.DSH_E2E_VIBEN_BASE_URL === ''
        ? []
        : [`- id: dsh-invest-provider-viben\n  config:\n    baseUrl: ${JSON.stringify(process.env.DSH_E2E_VIBEN_BASE_URL)}\n    openBrowser: false`]),
      `- id: dsh-invest-ai\n  config:\n    baseUrl: ${JSON.stringify(process.env.DSH_E2E_TOKEN_PLAN_BASE_URL ?? tokenPlanMock?.url ?? '')}\n    openBrowser: false`,
    ];
    await writeFile(
      join(dshHome, 'profiles', 'web', 'cordis.patch.yml'),
      `${patchRows.join('\n')}\n`,
      'utf8',
    );

    if (process.env.DSH_E2E_REAL_CCXT !== '1') {
      const ccxtMockModule = join(ROOT, 'e2e', 'fixtures', 'mock-ccxt.mjs');
      process.env.DSH_INVEST_CCXT_MODULE = ccxtMockModule;
      console.info(`[e2e] CCXT mock: ${ccxtMockModule}`);
    } else {
      delete process.env.DSH_INVEST_CCXT_MODULE;
    }
    if ((process.env.FMP_API_KEY ?? '') === '') {
      console.warn('[e2e] 没有 FMP_API_KEY:e2e/integrations/dsh-invest-provider-fmp 的故事会被跳过(需要 Financial Modeling Prep 的 Key)');
    }
    if ((process.env.LONGBRIDGE_OAUTH_TOKEN ?? '') === ''
      && (process.env.LONGBRIDGE_ACCESS_TOKEN ?? '') === '') {
      console.warn('[e2e] 没有 LONGBRIDGE_OAUTH_TOKEN / LONGBRIDGE_ACCESS_TOKEN:e2e/integrations/dsh-invest-provider-longbridge 的故事会失败');
    }
    // 自动化任务的故事要一条不依赖公网、必定命中的事件源；只有这个隔离 DSH 会注册它。
    process.env.DSH_E2E_EVENT_SOURCE = '1';
    // 价格预警故事用确定性假行情源（schedule 包内，生产不注册）。
    process.env.DSH_E2E_PRICE_ALERT = '1';
    dshProcess = startDsh({ dshHome, workspace, pnpmDir });
    const appUrl = await dshProcess.url;
    console.log(`\n[e2e] DSH: ${appUrl}`);
    console.log(`[e2e] workspace: ${workspace}`);

    const playwrightArgs = ['exec', 'playwright', 'test', '--config', join(ROOT, 'playwright.config.ts')];
    // 只跑某个目录（CI 的 watchlist workflow 用），不传则跑 e2e/ 下全部故事。
    if (process.env.DSH_E2E_PATH !== undefined && process.env.DSH_E2E_PATH !== '') {
      playwrightArgs.push(...process.env.DSH_E2E_PATH.split(',').map((entry) => entry.trim()).filter(Boolean));
    }
    if (process.env.DSH_E2E_GREP !== undefined && process.env.DSH_E2E_GREP !== '') {
      playwrightArgs.push('--grep', process.env.DSH_E2E_GREP);
    }
    if (process.env.DSH_E2E_PROJECTS !== undefined && process.env.DSH_E2E_PROJECTS !== '') {
      for (const project of process.env.DSH_E2E_PROJECTS.split(',').map((entry) => entry.trim()).filter(Boolean)) {
        playwrightArgs.push('--project', project);
      }
    }
    await runAsync('pnpm', playwrightArgs, {
      cwd: ROOT,
      env: {
        ...process.env,
        DSH_E2E_URL: appUrl,
        DSH_E2E_WORKSPACE: workspace,
        DSH_E2E_HOME: dshHome,
        DSH_E2E_RUN_ID: String(Date.now()),
      },
    });
    exitCode = 0;
  } catch (error) {
    console.error(`\n[e2e] 失败: ${error instanceof Error ? error.message : String(error)}`);
    if (dshProcess !== undefined) console.error(`\n[e2e] dsh 输出:\n${dshProcess.output()}`);
  } finally {
    await stopChild(dshProcess?.child);
    await tokenPlanMock?.close();
    await scriptedModel?.close();
    await vibenMock?.close();
    await tushareMock?.close();
    await eastmoneyMock?.close();
    if (process.env.DSH_E2E_KEEP === '1') {
      console.log(`[e2e] 保留现场: dshHome=${dshHome} workspace=${workspace}`);
    } else {
      await rm(dshHome, { recursive: true, force: true });
      await rm(workspace, { recursive: true, force: true });
    }
  }
  process.exitCode = exitCode;
}

await main();
