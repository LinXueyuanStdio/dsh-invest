import { resolve } from 'node:path';

import type { InvestActionInfo } from 'dsh-invest';

import { version } from '../package.json';

import { attach, fail, reportError, workspaceOf, type IO } from './attach.ts';
import type { HostClient, HostConnection, HostManifest } from 'dsh-invest-host-client';
import { EXIT } from './exit.ts';
import { renderFlag, type GlobalFlags } from './flags.ts';
import { commandOf, findAction, flagSpecsOf } from './manifest.ts';
import { projectFields, renderJson, renderText } from './render.ts';
import { sessionIdOf } from './session.ts';

/**
 * 不来自动作注册表的内置命令：`list` / `help` / `doctor`（+ `version`）。
 *
 * 命令面是注册表的投影，所以这里出现的一切都必须回答一个注册表回答不了的问题：
 * 这台机器能做什么（list）、这一条动作怎么调（help）、为什么它和我想的不一样（doctor）。
 *
 * @module dsh-invest-cli/commands
 */

/**
 * `--help` / `help` 的静态用法。它**刻意不连宿主**:起来的宿主会拿湖写锁、
 * 跑账户采样,为一页帮助付出这个代价不划算。
 */
export const USAGE = `用法: dsh-invest <command> [options]

  dsh-invest [list] [--group <组>] [--search <关键词>]
                                        按名称或标题查找动作（没有宿主就起一个）
  dsh-invest help [组 [子命令]]         单条动作的完整说明：参数、返回、示例、失败码、联动
  dsh-invest help <完整动作名>          也可用 call <name> --help，查看帮助不会启动宿主
  dsh-invest <组> <子命令> [参数]       等价于 call <组>.<子命令>
  dsh-invest call <name> [--args <JSON 或 @文件>]  按完整动作名调用
  dsh-invest doctor                     连的是谁、哪个工作区、插件位、湖锁
  dsh-invest version                    打印 CLI 版本
  dsh-invest --help, -h                 打印这份帮助

全局开关:
  --json                机器可读输出（失败也是 JSON 信封）
  --fields a,b,c        只保留结果的顶层字段
  --workspace <dir>     本次写进哪个工作区（缺省 cwd）
  --profile <name>      spawn 用的 DSH profile，缺省 web（desktop 由桌面应用独占）
  --no-spawn            没有宿主也不起进程
  --keep                起过的宿主留给它自己跑（默认随 CLI 退出被收掉）。它是短命采样器：
                        账户采样与触发盯价随进程结束而停，别把它当成常驻服务
  --url <url> --token <token> --endpoint <file>   直接指定宿主，跳过发现
  --timeout <ms>                                   单次请求上限；不给则按动作声明的 timeoutMs + 5s
  --start-timeout <ms>                             等自起宿主就绪的上限
  --verbose --quiet

退出码: 0 成功 · 1 内部错误 · 2 用法 · 3 被拒绝 · 4 状态未知 · 5 连不上/起不来
        6 令牌不对 · 7 契约不兼容 · 8 没有这个动作 · 9 冲突
`;

/**
 * 版本号来自**构建时**内联的 package.json:运行期不读盘、不连宿主、不 spawn。
 * 因此 `version` 在任何机器状态下都能回答。
 */
export function runVersion(io: IO): number {
  io.stdout(`dsh-invest ${version}\n`);
  return 0;
}

/** JSON 和 --fields 都使用结构化数据，默认文本才排版成分组、帮助或诊断。 */
function printResult(io: IO, globals: GlobalFlags, data: unknown, text: () => string): number {
  const value = globals.fields === undefined ? data : projectFields(data, globals.fields);
  const result = globals.json
    ? renderJson(value)
    : globals.fields === undefined ? text() : renderText(value);
  if (result !== '') io.stdout(`${result}\n`);
  return EXIT.ok;
}

function printList(io: IO, globals: GlobalFlags, manifest: HostManifest, actions: readonly InvestActionInfo[]): number {
  return printResult(io, globals, { ...manifest, actions }, () => groupedText(actions));
}

export async function runList(
  rest: readonly string[],
  raw: readonly string[],
  globals: GlobalFlags,
  io: IO,
): Promise<number> {
  const option = listOptions(rest, raw);
  if ('error' in option) return fail(io, globals, EXIT.usage, option.error);

  const workspace = workspaceOf(globals, io);
  const attached = await attach(globals, io, workspace);
  if (!attached.ok) return fail(io, globals, attached.code, attached.message);

  try {
    const manifest = await attached.client.listActions();
    const selected = selectGroup(manifest.actions, option.group);
    if (!selected.ok) return fail(io, globals, EXIT.usage, selected.message);

    const query = option.search?.toLowerCase();
    const matches = query === undefined
      ? selected.actions
      : selected.actions.filter(({ name, title }) =>
          name.toLowerCase().includes(query) || title.toLowerCase().includes(query),
        );
    return printList(io, globals, manifest, matches);
  } catch (error) {
    return reportError(error, io, globals);
  } finally {
    await attached.finish();
  }
}

/**
 * `help [组 [子命令]]`。
 *
 * **从不 spawn**：帮助的代价必须比"先起一个宿主"小，否则用户会为了一页参数
 * 顺手拿到一个握着湖写锁的第二宿主。没有宿主时提示先启动宿主。
 */
export async function runHelp(
  rest: readonly string[],
  raw: readonly string[],
  globals: GlobalFlags,
  io: IO,
  exactName = false,
): Promise<number> {
  if (rest.length > 2) {
    return fail(io, globals, EXIT.usage, `help 最多接受「组 子命令」两段：${rest.join(' ')}`);
  }
  if (raw.length > 0) {
    return fail(io, globals, EXIT.usage, `help 不接受参数：${raw.join(' ')}`);
  }
  if (rest.length === 0) {
    io.stdout(USAGE);
    return EXIT.ok;
  }

  const workspace = workspaceOf(globals, io);
  const attached = await attach(globals, io, workspace, { allowSpawn: false });
  if (!attached.ok) {
    // 没有宿主是帮助最常见的处境，值得一句**指向下一步**的话，而不是 discover 的
    // 内部措辞。它仍然是 5：脚本该知道这不是"没有这个动作"。走 `fail()` 而不是
    // 直接写 stderr —— `--json` 的失败信封是文档化的机器契约，不能在这里破例。
    if (attached.code === EXIT.unreachable && !globals.endpoint) {
      return fail(
        io,
        globals,
        EXIT.unreachable,
        '没有找到宿主。请先打开 DSH，或运行 dsh-invest list --keep 将宿主留在后台，再查看动作帮助。',
      );
    }
    return fail(io, globals, attached.code, attached.message);
  }

  try {
    const manifest = await attached.client.listActions();
    const group = rest[0] ?? '';
    const verb = rest[1];
    const action = verb === undefined
      ? manifest.actions.find((item) => item.name === group)
      : findAction(manifest.actions, group, verb);
    // 原有的组名优先。无点号动作恰好和组同名时，call <name> --help 可明确指定动作。
    if (verb === undefined && !exactName && !group.includes('.')) {
      const selected = selectGroup(manifest.actions, group);
      if (selected.ok) return printList(io, globals, manifest, selected.actions);
      if (!action) return fail(io, globals, EXIT.usage, selected.message);
    }
    if (action !== undefined) {
      return printResult(io, globals, action, () => actionHelp(action));
    }
    return fail(io, globals, EXIT.notFound, `没有这个动作：${rest.join(' ')}（用 dsh-invest list 看可用动作）`);
  } catch (error) {
    return reportError(error, io, globals);
  } finally {
    await attached.finish();
  }
}

/**
 * `doctor`：一行一项，回答"为什么它和我想的不一样"（spec §9）。
 *
 * 它连宿主、也允许 spawn：一个连不上宿主的人最需要的就是这份诊断，而"先自己起一个
 * 看看"正好是 list/doctor 这一类入口存在的理由。`/health` 读不到时如实说，不编。
 */
export async function runDoctor(globals: GlobalFlags, io: IO): Promise<number> {
  const workspace = workspaceOf(globals, io);
  const attached = await attach(globals, io, workspace);
  if (!attached.ok) return fail(io, globals, attached.code, attached.message);

  try {
    const manifest = await attached.client.listActions();
    const health = await healthOf(attached.client);
    const { connection, client } = attached;
    const record = connection.record;
    // 只投影诊断要用的字段，不能把 connection.token、端点记录或 /health 原样输出。
    const report = {
      mode: modeOf(connection),
      origin: new URL(connection.origin).origin,
      pid: attached.pid ?? record?.pid ?? null,
      host: {
        version: manifest.host.version || record?.version || null,
        build: manifest.host.build || record?.build || null,
      },
      apiVersion: manifest.apiVersion,
      workspace,
      hostWorkspace: record?.workspace || null,
      lake: health.ok ? lakeOf(health.value['lake']) : null,
      healthAvailable: health.ok,
      actions: {
        total: manifest.actions.length,
        groups: countsBy(manifest.actions, groupOf),
        classes: countsBy(manifest.actions, (action) => action.class ?? 'headless'),
      },
      plugins: {
        sources: await countOf(client, 'settings.list_sources', workspace, io),
        executors: await countOf(client, 'executor.list', workspace, io),
      },
      sessionId: sessionIdOf(io.env) ?? null,
      tokenSource: tokenSource(connection),
    };
    return printResult(io, globals, report, () => {
      const { pid, host, hostWorkspace, lake, plugins, sessionId, actions } = report;
      const pidText = pid === null ? 'pid 未知' : `pid ${pid}`;
      const versionText = !host.version && !host.build ? '版本未知' : `${host.version ?? '?'}/${host.build ?? '?'}`;
      const lines = [
        row('mode', report.mode),
        row('origin', `${report.origin} (${pidText}, ${versionText}, apiVersion ${report.apiVersion})`),
        row('workspace', workspace),
      ];
      if (hostWorkspace && resolve(hostWorkspace) !== resolve(workspace)) {
        lines.push(row('workspace', `宿主记录: ${hostWorkspace}（与调用方不同：湖归宿主进程的工作区）`));
      }
      const groups = Object.entries(actions.groups);
      const summary = groups.map(([group, count]) => `${group} ${count}`).join('、');
      lines.push(
        row('lake', health.ok ? lakeText(lake) : `（/health 读不到：${health.message}）`),
        row('actions', `${actions.total} host (${groups.length} groups${summary ? ': ' + summary : ''})`),
        row('plugins', `source ${plugins.sources ?? '(不可用)'}、executor ${plugins.executors ?? '(不可用)'}`),
        row('session', sessionId ?? '（没有 DSH_SESSION_ID：Executor Session 没有属主，live 审批无法到位）'),
        row('token', report.tokenSource),
      );
      return lines.join('\n');
    });
  } catch (error) {
    return reportError(error, io, globals);
  } finally {
    await attached.finish();
  }
}

const LABEL_WIDTH = 11;

function row(label: string, value: string): string {
  return `${label.padEnd(LABEL_WIDTH)}${value}`;
}

/** spec §9 的三个词：attached / spawned / url。 */
function modeOf(connection: HostConnection): string {
  switch (connection.mode) {
    case 'spawned':
      return 'spawned';
    case 'file':
      return 'attached';
    case 'url':
    case 'env':
      return 'url';
  }
}

function lakeOf(lake: unknown) {
  if (!isRecord(lake)) return null;
  return {
    root: typeof lake['root'] === 'string' && lake['root'] !== '' ? lake['root'] : null,
    readOnly: typeof lake['readOnly'] === 'boolean' ? lake['readOnly'] : null,
    writerPid: typeof lake['writerPid'] === 'number' ? lake['writerPid'] : null,
  };
}

function lakeText(lake: ReturnType<typeof lakeOf>): string {
  if (!lake) return '（宿主没有回报湖状态）';
  const { root, readOnly, writerPid } = lake;
  if (root === null && readOnly === null) return '未回报（宿主没有回报 lake.root / lake.readOnly）';
  const writer = writerPid === null ? '' : `, writerPid: ${writerPid}`;
  return `${root ?? '(根未知)'} (readOnly: ${readOnly ?? '未知'}${writer})`;
}

function countsBy(actions: readonly InvestActionInfo[], keyOf: (action: InvestActionInfo) => string) {
  const counts = new Map<string, number>();
  for (const action of actions) {
    const key = keyOf(action);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Object.fromEntries(counts);
}

/** 令牌从哪来。它决定"换一个宿主之后为什么突然 403"该怎么解释。 */
function tokenSource(connection: HostConnection): string {
  switch (connection.mode) {
    case 'url':
      return connection.token === '' ? '无' : '--token';
    case 'env':
      return connection.token === '' ? '无' : '环境变量 DSH_INVEST_TOKEN';
    case 'file':
      return '端点记录';
    case 'spawned':
      return '自起宿主';
  }
}

async function healthOf(
  client: HostClient,
): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; message: string }> {
  try {
    return { ok: true, value: await client.health() };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/** 分页清单取总数，不能用第一页的长度冒充总数。 */
async function countOf(
  client: HostClient,
  name: string,
  workspace: string,
  io: IO,
): Promise<number | null> {
  const sessionId = sessionIdOf(io.env);
  try {
    const envelope = await client.dispatch(
      name,
      {},
      sessionId === undefined ? { cwd: workspace } : { cwd: workspace, sessionId },
    );
    if (!envelope.ok) return null;
    const { result } = envelope;
    if (Array.isArray(result)) return result.length;
    if (!isRecord(result) || result['ok'] === false) return null;
    const total = result['total'];
    return typeof total === 'number' && Number.isSafeInteger(total) && total >= 0 ? total : null;
  } catch {
    // doctor 的职责是报告，不是因为一条枚举动作失败就整份诊断作废。
    return null;
  }
}

/** 仅 list 使用的筛选开关，不占用普通动作的参数名。 */
function listOptions(
  rest: readonly string[],
  raw: readonly string[],
): { group?: string; search?: string } | { error: string } {
  if (rest.length > 0) {
    // 动作名恰好叫 `list.xxx` 时，命令面会与内置 `list` 撞名；这一句要能把它
    // 指向唯一可行的入口，否则用户只会看到「不接受位置参数」而不知道该怎么办。
    const first = rest[0] ?? '';
    const callHint = first === '' ? '' : `；若它是一条动作，用 dsh-invest call list.${first}`;
    return {
      error: `list 不接受位置参数：${rest.join(' ')}（按组过滤用 --group <组>）${callHint}`,
    };
  }

  const options: { group?: string; search?: string } = {};
  for (let index = 0; index < raw.length; index += 1) {
    const token = raw[index] ?? '';
    const eq = token.indexOf('=');
    const flag = eq < 0 ? token : token.slice(0, eq);
    if (flag !== '--group' && flag !== '--search') {
      return { error: `list 不认识的参数：${token}（可用 --group <组> 或 --search <关键词>）` };
    }
    const key = flag === '--group' ? 'group' : 'search';
    if (options[key] !== undefined) return { error: `${flag} 只能给一次` };
    if (eq < 0) index += 1;
    const value = (eq < 0 ? raw[index] : token.slice(eq + 1))?.trim();
    if (!value || (eq < 0 && value.startsWith('-'))) return { error: `${flag} 缺少值` };
    options[key] = value;
  }
  return options;
}

type GroupSelection =
  | { ok: true; actions: readonly InvestActionInfo[] }
  | { ok: false; message: string };

function selectGroup(actions: readonly InvestActionInfo[], group: string | undefined): GroupSelection {
  if (group === undefined) return { ok: true, actions };

  const groups = groupsOf(actions);
  if (!groups.includes(group)) {
    return {
      ok: false,
      message: `没有这个组：${group}（可用的组：${groups.join('、') || '（空）'}）`,
    };
  }
  return { ok: true, actions: actions.filter((action) => groupOf(action) === group) };
}

function groupsOf(actions: readonly InvestActionInfo[]): string[] {
  const groups: string[] = [];
  for (const action of actions) {
    const group = groupOf(action);
    if (!groups.includes(group)) groups.push(group);
  }
  return groups;
}

/** 没有点号的动作只能走 `call`；它仍然要出现在 `list` 里，否则没人发现得了它。 */
const NO_GROUP = '(无组)';

function groupOf(action: InvestActionInfo): string {
  return commandOf(action)?.group ?? NO_GROUP;
}

function verbOf(action: InvestActionInfo): string {
  return commandOf(action)?.verb ?? action.name;
}

/** `<组>` 标题 + 一行一个动作。组的顺序 = 注册表里第一次出现的顺序。 */
function groupedText(actions: readonly InvestActionInfo[]): string {
  const groups = new Map<string, string[]>();
  for (const action of actions) {
    const group = groupOf(action);
    const lines = groups.get(group) ?? [];
    lines.push(`  ${verbOf(action)}  ${action.title}`);
    groups.set(group, lines);
  }

  const lines: string[] = [];
  for (const [group, entries] of groups) lines.push(group, ...entries);
  return lines.join('\n');
}

/** 单个动作的帮助。标签宽度 13：`idempotency` 是这里最长的标签。 */
const HELP_LABEL_WIDTH = 13;

function actionHelp(action: InvestActionInfo): string {
  const specs = flagSpecsOf(action);
  const required = specs.filter((spec) => spec.required);
  const properties = isRecord(action.args?.['properties']) ? action.args['properties'] : {};

  const lines = [
    `${action.name}  ${action.title}`,
    helpRow('side', action.side),
    helpRow('idempotency', action.idempotency),
    helpRow('timeoutMs', action.timeoutMs === undefined ? '（默认）' : String(action.timeoutMs)),
  ];
  if (action.class !== undefined) lines.push(helpRow('class', action.class));
  if (action.displayAt !== undefined) lines.push(helpRow('displayAt', action.displayAt));
  if (required.length > 0) lines.push(helpRow('required', required.map(renderFlag).join('、')));

  if (specs.length === 0) {
    lines.push(helpRow('params', '（不接受参数）'));
  } else {
    lines.push('params');
    for (const spec of specs) {
      // 保留名印成「请用 --args 传」：它在 parseGlobal 那层会被全局开关吞掉，
      // 印成可用参数只会让用户绕回同一句错误。
      const raw = properties[spec.arg];
      const property = isRecord(raw) ? raw : {};
      const type = schemaTypeOf({ ...property, type: spec.type });
      const note = typeof property['description'] === 'string' ? `  ${property['description']}` : '';
      lines.push(`  ${renderFlag(spec)}  ${type}${spec.required ? '  （必填）' : ''}${note}`);
    }
  }

  const returns = returnsOf(action.returns);
  if (returns !== undefined) {
    lines.push(returns.description === undefined ? 'returns' : helpRow('returns', returns.description));
    lines.push(...returns.rows);
  }
  if (action.examples !== undefined && action.examples.length > 0) {
    lines.push('examples');
    for (const example of action.examples) lines.push(`  ${JSON.stringify(example) ?? String(example)}`);
  }
  if (action.errors !== undefined && action.errors.length > 0) {
    lines.push(helpRow('errors', action.errors.join('、')));
  }
  if (action.links !== undefined && action.links.length > 0) {
    lines.push(helpRow('links', action.links.join('、')));
  }

  return lines.map((line) => line.trimEnd()).join('\n');
}

/** `returns` 的文本面：一句话描述 + 每个顶层字段一行。行已经带缩进。 */
interface ReturnsHelp {
  readonly description?: string;
  readonly rows: readonly string[];
}

/**
 * `returns` 是 JSON-Schema 子集，不是任意 JSON：只展开一层 `properties`，
 * 嵌套对象留在类型列里。再深一层就会让一页帮助变成半张 schema 树，而终端里
 * 真正要回答的是「成功会拿到哪几个字段」。
 */
function returnsOf(schema: unknown): ReturnsHelp | undefined {
  if (!isRecord(schema)) return undefined;
  const description = typeof schema['description'] === 'string' ? schema['description'] : undefined;
  const properties = isRecord(schema['properties']) ? Object.entries(schema['properties']) : [];
  if (properties.length === 0) {
    const type = schemaTypeOf(schema) ?? JSON.stringify(schema);
    if (type === undefined) return undefined;
    return { description: description === undefined ? type : `${type}  ${description}`, rows: [] };
  }

  const fields = properties.map(([name, raw]) => {
    const property = isRecord(raw) ? raw : {};
    const note = typeof property['description'] === 'string' ? `  ${property['description']}` : '';
    return { name, text: `${schemaTypeOf(property) ?? 'any'}${note}` };
  });
  const width = Math.max(...fields.map((field) => field.name.length));
  return {
    ...(description === undefined ? {} : { description }),
    rows: fields.map((field) => `  ${field.name.padEnd(width)}  ${field.text}`),
  };
}

/** 类型列：`array<object>` 比 `array` 多回答一个问题；枚举跟在同一行。 */
function schemaTypeOf(schema: Record<string, unknown>): string | undefined {
  const type = schema['type'];
  if (typeof type !== 'string') return undefined;
  const itemType = isRecord(schema['items']) ? schema['items']['type'] : undefined;
  const base = type === 'array' && typeof itemType === 'string' ? `array<${itemType}>` : type;
  const values = Array.isArray(schema['enum']) ? schema['enum'] : undefined;
  return values === undefined ? base : `${base}  enum: ${values.join('、')}`;
}

function helpRow(label: string, value: string): string {
  return `${label.padEnd(HELP_LABEL_WIDTH)}${value}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
