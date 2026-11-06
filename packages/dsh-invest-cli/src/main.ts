import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { ActionResult, InvestActionInfo } from 'dsh-invest';

import { connect, HostError, type HostClient } from './client.ts';
import { runVersion } from './commands.ts';
import { discover, type DiscoveryOptions, type SpawnHost } from './discover.ts';
import { EXIT, exitCodeOfOutcome, outcomeOf, type OUTCOME } from './exit.ts';
import { buildActionArgs, parseGlobal, RESERVED_FLAGS, type GlobalFlags } from './flags.ts';
import { findAction, flagSpecsOf } from './manifest.ts';
import { projectFields, renderJson, renderText } from './render.ts';
import { sessionIdOf } from './session.ts';

/**
 * CLI 与进程世界的接缝。全部从外部注入:用例因此不需要真终端、真环境变量、
 * 真工作目录,也不需要真宿主。
 */
export interface IO {
  stdout(s: string): void;
  stderr(s: string): void;
  env: NodeJS.ProcessEnv;
  cwd: string;
  /** 替换网络层。只为测试注入；生产路径用全局 fetch。 */
  fetchImpl?: typeof fetch;
  /** `discover` 的 spawn 接缝。Task 12 接真实现；本任务只让测试能注入。 */
  spawnHost?: SpawnHost;
}

/**
 * `--help` / `-h` 的静态帮助。它**刻意不连宿主**:起来的宿主会拿湖写锁、
 * 跑账户采样,为一页帮助付出这个代价不划算。
 */
const USAGE = `用法: dsh-invest <command> [options]

  version                    打印 CLI 版本
  list                       列宿主动作（允许起一个宿主）
  call <name> --args <json>  调一个宿主动作
  <group> <verb>             投影命令，等价于 call <group>.<verb>
  --help, -h                 打印这份帮助

其余命令(help、doctor)尚未实现。
`;

/**
 * 只解析第一个 token。返回值是进程退出码:stdout 只放结果,出错一律 stderr。
 *
 * 分派表就是接口（Task 12 会把它拆成 commands）:
 *
 * | 命令 | 连宿主 | 允许 spawn |
 * |---|---|---|
 * | `version` / `--help` | 否 | 否 |
 * | `list` | 是 | 是 |
 * | `call` / 投影命令 | 是 | 是 |
 * | `help` / `doctor` | — | 尚未实现 |
 */
export async function main(argv: readonly string[], io: IO): Promise<number> {
  const first = argv[0];

  if (first === 'version') return runVersion(io);
  if (first === '--help' || first === '-h') {
    io.stdout(USAGE);
    return EXIT.ok;
  }

  const parsed = parseGlobal(argv);
  if ('error' in parsed) {
    // 解析失败时还没有 `globals`，但 --json 仍然应该得到信封而不是一行中文。
    return fail(io, { json: wantsJson(argv) }, EXIT.usage, parsed.error);
  }
  const { globals, command, raw } = parsed;

  // `--help` 在任意层级都有效。单动作的帮助是 Task 12；在那之前给静态用法，
  // 而不是去连宿主 —— 帮助不该起进程。
  if (globals.help) {
    io.stdout(USAGE);
    return EXIT.ok;
  }

  const name = command[0];
  if (name === 'list') return runList(command.slice(1), raw, globals, io);
  if (name === 'call') return runCall(command.slice(1), raw, globals, io);

  if (name === undefined || name === 'help' || name === 'doctor') {
    // `help`/`doctor` 是 Task 12；无参数 = list 也留到那时。保持"尚未实现"比
    // 半吊子实现好 —— 一个会说谎的 doctor 比没有更糟。
    return fail(io, globals, EXIT.usage, '尚未实现');
  }

  // 投影命令恰好两段：多出来的段数意味着敲错了子命令，不能静默地只跑前两段。
  if (command.length > 2) {
    return fail(
      io,
      globals,
      EXIT.usage,
      `命令太长：${command.join(' ')}。动作命令是「组 子命令」两段；参数请用 --开关 或 --args 传。`,
    );
  }
  const verb = command[1];
  if (verb === undefined) {
    return fail(
      io,
      globals,
      EXIT.usage,
      `不认识的命令：${name}（动作命令是「组 子命令」两段）`,
    );
  }
  return runProjected(name, verb, raw, globals, io);
}

/** `list`：发现（允许 spawn）→ manifest → 文本或原始 JSON。 */
async function runList(
  rest: readonly string[],
  raw: readonly string[],
  globals: GlobalFlags,
  io: IO,
): Promise<number> {
  // `--group` 是 spec 里的 `list` 过滤器，Task 12 才实现。在那之前**明确拒绝**，
  // 不静默忽略一个过滤条件 —— 用户会以为列出来的就是筛过的。
  if (rest.length > 0 || raw.length > 0) {
    const extra = [...rest, ...raw].join(' ');
    return fail(io, globals, EXIT.usage, `list 还不支持这些参数：${extra}（--group 留给后续版本）`);
  }

  const workspace = workspaceOf(globals, io);
  const attached = await attach(globals, io, workspace);
  if (!attached.ok) return fail(io, globals, attached.code, attached.message);

  try {
    const manifest = await attached.client.listActions();
    if (globals.json) {
      // 原始 manifest：不套信封、不裁字段 —— `| jq '.actions'` 要能直接工作。
      io.stdout(`${renderJson(manifest)}\n`);
      return EXIT.ok;
    }
    for (const action of manifest.actions) io.stdout(`${action.name}  ${action.title}\n`);
    return EXIT.ok;
  } catch (error) {
    return reportError(error, io, globals);
  } finally {
    await attached.client.close();
  }
}

/** `call <name>`：逃生门，任何宿主动作都能用，含没有干净投影的。 */
async function runCall(
  names: readonly string[],
  raw: readonly string[],
  globals: GlobalFlags,
  io: IO,
): Promise<number> {
  const name = names[0];
  if (names.length !== 1 || name === undefined) {
    return fail(io, globals, EXIT.usage, 'call 需要一个动作名：call <name> --args <json>');
  }
  return runResolved(
    (actions) => actions.find((action) => action.name === name),
    name,
    raw,
    globals,
    io,
  );
}

/** `<group> <verb>`：注册表投影出来的命令。 */
async function runProjected(
  group: string,
  verb: string,
  raw: readonly string[],
  globals: GlobalFlags,
  io: IO,
): Promise<number> {
  return runResolved(
    (actions) => findAction(actions, group, verb),
    `${group} ${verb}`,
    raw,
    globals,
    io,
  );
}

/** 发现 → 拉 manifest → 按投影/名字找到动作 → 派发。找不到动作是 8，不是 2。 */
async function runResolved(
  lookup: (actions: readonly InvestActionInfo[]) => InvestActionInfo | undefined,
  description: string,
  raw: readonly string[],
  globals: GlobalFlags,
  io: IO,
): Promise<number> {
  const workspace = workspaceOf(globals, io);
  const attached = await attach(globals, io, workspace);
  if (!attached.ok) return fail(io, globals, attached.code, attached.message);

  try {
    const manifest = await attached.client.listActions();
    const action = lookup(manifest.actions);
    if (action === undefined) {
      return fail(
        io,
        globals,
        EXIT.notFound,
        `没有这个动作：${description}（用 dsh-invest list 看可用动作）`,
      );
    }
    return await runAction(action, raw, globals, io, attached.client, workspace);
  } catch (error) {
    return reportError(error, io, globals);
  } finally {
    await attached.client.close();
  }
}

/** 参数映射、会话检查、派发与输出。所有"在发请求之前就该拒绝"的判断都在这里。 */
async function runAction(
  action: InvestActionInfo,
  raw: readonly string[],
  globals: GlobalFlags,
  io: IO,
  client: HostClient,
  workspace: string,
): Promise<number> {
  const escaped = hasEscapedArgs(raw);

  /*
   * 与全局开关同名的动作参数会被 parseGlobal 先吞掉 —— 用户敲 `--json` 永远到不了
   * action 的参数里。所以必须在拿到动作后拒绝，并明确指向 `--args`，否则用户会
   * 卡在一个"明明传了参数却说没传"的循环里。
   *
   * `args` / `session-id` 除外：它们不是"与全局开关撞车"，而是各自有专门的拒绝
   * （前者是逃生门本身，后者由 buildActionArgs 报错）。
   */
  if (!escaped) {
    const collision = flagSpecsOf(action).find(
      (spec) =>
        spec.flag !== 'args' &&
        spec.flag !== 'session-id' &&
        RESERVED_FLAGS.includes(spec.flag),
    );
    if (collision !== undefined) {
      return fail(
        io,
        globals,
        EXIT.usage,
        `动作 ${action.name} 的参数 --${collision.flag} 与全局开关同名，请用 --args 传`,
      );
    }
  }

  const built = buildActionArgs(action, raw);
  if ('error' in built) {
    return fail(io, globals, EXIT.usage, built.error);
  }

  const sessionId = sessionIdOf(io.env);
  if (Object.hasOwn(built.args, 'sessionId') && built.args['sessionId'] !== sessionId) {
    // 能被指定就能被冒充：与"不提供 --session-id"是同一条规则。
    return fail(
      io,
      globals,
      EXIT.usage,
      '--args 里的 sessionId 与 DSH_SESSION_ID 不一致：会话身份只能来自环境变量',
    );
  }

  let envelope: ActionResult;
  try {
    envelope = await client.dispatch(
      action.name,
      built.args,
      sessionId === undefined ? { cwd: workspace } : { cwd: workspace, sessionId },
    );
  } catch (error) {
    return reportError(error, io, globals);
  }

  const outcome = outcomeOf(envelope);
  if (outcome.kind === 'nested' && globals.json && envelope.ok) {
    // spec §8:业务拒绝在 wire 上是成功的结果,`--json` 时**原样**打印那个对象。
    // 改造它(哪怕只是加个信封)会把宿主的事实变成 CLI 的意见。`--fields` 不作用于
    // 失败:裁掉 `ok`/`code` 之后它就不再是一个可判读的拒绝。
    io.stdout(`${renderJson(envelope.result)}\n`);
    return exitCodeOfOutcome(outcome);
  }
  return emit(outcome, globals, io);
}

/** 结果与失败各走哪条流、退出码是多少，集中一处。 */
function emit(outcome: OUTCOME, globals: GlobalFlags, io: IO): number {
  const code = exitCodeOfOutcome(outcome);

  if (outcome.kind === 'ok') {
    const value =
      globals.fields === undefined
        ? outcome.result
        : projectFields(outcome.result, globals.fields);
    io.stdout(`${globals.json ? renderJson(value) : renderText(value)}\n`);
    return code;
  }

  if (outcome.kind === 'wire') {
    return fail(io, globals, code, outcome.message, {
      code: outcome.code,
      retryable: outcome.retryable,
    });
  }

  // 嵌套的业务拒绝：wire 上是成功，语义上不是。--json 的原始对象已经在
  // runAction 里打印过了，这里只剩"失败要有一行可读的话"。
  return fail(io, globals, code, outcome.message);
}

/**
 * 所有失败的唯一出口。
 *
 * 文本模式一行人话；`--json` 一个机器可读信封。连接层的失败（没有宿主、连不上、
 * 令牌不对）恰恰是脚本最常遇到的一类，把信封只留给 wire 失败会让 `--json` 在最
 * 需要它的时候不可解析。
 *
 * 信封里的 `code`：wire 失败保留宿主给的字符串码（`options.code`），其余用退出码
 * —— 这类失败没有宿主码，退出码就是最稳的分类。`retryable` 缺省时按"重试一次
 * 有没有可能成功"推：只有 unreachable（5）是。
 */
function fail(
  io: IO,
  globals: Pick<GlobalFlags, 'json'>,
  exitCode: number,
  message: string,
  options: { code?: string; retryable?: boolean } = {},
): number {
  const retryable = options.retryable ?? exitCode === EXIT.unreachable;
  io.stderr(
    globals.json
      ? `${renderJson({ ok: false, code: options.code ?? exitCode, message, retryable })}\n`
      : `${message}\n`,
  );
  return exitCode;
}

/**
 * 发现并连上。`allowSpawn=false` 用于令牌换代时的重新发现：一个 403 不该顺手
 * 再起一个宿主进程。
 */
async function attach(
  globals: GlobalFlags,
  io: IO,
  workspace: string,
): Promise<{ ok: true; client: HostClient } | { ok: false; code: number; message: string }> {
  const found = await discover(discoveryOptions(globals, io, workspace, true));
  if (!found.ok) return found;

  const client = connect(found.connection, {
    ...(io.fetchImpl === undefined ? {} : { fetchImpl: io.fetchImpl }),
    rediscover: async () => {
      const again = await discover(discoveryOptions(globals, io, workspace, false));
      return again.ok ? again.connection : undefined;
    },
  });
  return { ok: true, client };
}

function discoveryOptions(
  globals: GlobalFlags,
  io: IO,
  workspace: string,
  allowSpawn: boolean,
): DiscoveryOptions {
  return {
    workspace,
    env: io.env,
    noSpawn: globals.noSpawn || !allowSpawn,
    profile: globals.profile,
    startTimeoutMs: globals.startTimeoutMs,
    ...(globals.url === undefined ? {} : { url: globals.url }),
    ...(globals.token === undefined ? {} : { token: globals.token }),
    ...(globals.endpoint === undefined ? {} : { endpoint: globals.endpoint }),
    ...(io.fetchImpl === undefined ? {} : { fetchImpl: io.fetchImpl }),
    ...(io.spawnHost === undefined ? {} : { spawnHost: io.spawnHost }),
  };
}

/** 本次要写进哪个工作区：`--workspace` 相对 `cwd` 解析；否则就是 cwd 本身。 */
function workspaceOf(globals: GlobalFlags, io: IO): string {
  return globals.workspace === undefined
    ? resolve(io.cwd)
    : resolve(io.cwd, globals.workspace);
}

function hasEscapedArgs(raw: readonly string[]): boolean {
  return raw.some((token) => token === '--args' || token.startsWith('--args='));
}

/** 解析失败时猜 `--json` 只看字面开关；`--json=false` 不算。 */
function wantsJson(argv: readonly string[]): boolean {
  return argv.some((token) => token === '--json' || token === '--json=true');
}

/** `HostError` 的四类失败各自对应一个退出码；其它异常是 CLI 自己的 bug → 1。 */
function reportError(error: unknown, io: IO, globals: GlobalFlags): number {
  if (error instanceof HostError) {
    const code = hostErrorExitCode(error.kind);
    return fail(io, globals, code, error.message);
  }
  return fail(io, globals, EXIT.internal, error instanceof Error ? error.message : String(error));
}

function hostErrorExitCode(kind: HostError['kind']): number {
  switch (kind) {
    case 'unreachable':
      return EXIT.unreachable;
    case 'auth':
      return EXIT.auth;
    case 'incompatible':
      return EXIT.incompatible;
    case 'http':
      return EXIT.internal;
    default:
      return EXIT.internal;
  }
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
