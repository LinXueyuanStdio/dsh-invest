/**
 * `invest_action` —— agent 能看到的唯一工具。
 *
 * 做法刻意朴素:参数只有 `{ name, args }`,其余全靠 `list_actions` 在运行期发现。
 * 这样加一个能力不需要改工具描述,也就不需要让模型重新学会一个工具。
 *
 * @module dsh-invest/host/actions/tool
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import {
  failure,
  type ActionErrorCode,
  type ActionResult,
  type ActionRunContext,
} from '../../shared/actions.ts';
import type { Broker } from './broker.ts';

/** 工具渲染出的一段文本;形状对齐宿主的 content block。 */
export interface ToolContentBlock {
  readonly type: 'text';
  readonly text: string;
}

/**
 * 宿主 `ToolRunContext` 的最小结构切面。
 *
 * 只读两个字段:`exec.agent.session.header.cwd` 与 `exec.agent.session.id`。
 * `header.cwd` 是**唯一**正确的工具侧工作区来源 —— 进程 cwd 在 Desktop 下常常是
 * home,把它当工作区会让文件落在用户主目录。`session.id` 是路由客户端动作的依据:
 * 同一进程里可以同时开着多个会话的页面,请求只能回到**发起调用的那个会话**。
 *
 * 形状与 `dsh-session` 一致:Session 的 `id` 是 branded string,`header.cwd` 是
 * 宿主创建会话时校验过的绝对路径。注意 `id` 不在 header 里(header 上的同名字段
 * 也是 `id`,没有 `header.sessionId`)。
 */
export interface ToolRunContextLike {
  readonly agent?: {
    readonly session?: {
      readonly id?: unknown;
      readonly header?: {
        readonly cwd?: unknown;
      };
    };
  };
  /** 宿主工具回合的取消信号(见 ToolRunContext)。 */
  readonly signal?: unknown;
}

/** 宿主 tools 服务要求的工具定义(只写本包用得到的部分)。 */
export interface InvestActionToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  readonly output: {
    readonly schema: Record<string, unknown>;
    /** 宿主按 `render(本次工具参数, 执行结果)` 调用(见 dsh-tools 的 tool 执行面)。 */
    render(args: unknown, value: unknown): readonly ToolContentBlock[];
  };
  /** 宿主按 `execute(本次工具参数, ToolRunContext)` 调用。 */
  execute(args: unknown, exec?: ToolRunContextLike): Promise<ActionResult>;
}

/**
 * 从工具执行上下文里取出调用方会话的工作区与会话 id。
 * @param exec - 宿主给的 `ToolRunContext`(测试里可以是结构替身)。
 * @returns 去掉非法值之后的运行上下文。
 */
export function actionContextOf(exec: ToolRunContextLike | undefined): ActionRunContext {
  const cwd = exec?.agent?.session?.header?.cwd;
  const sessionId = exec?.agent?.session?.id;
  const signal = exec?.signal;
  const hasCwd = typeof cwd === 'string' && cwd.trim() !== '';
  const hasSession = typeof sessionId === 'string' && sessionId.trim() !== '';
  // 跨 realm 的 AbortSignal 形状判定:只认 aborted + addEventListener,不 `instanceof`。
  const hasSignal = typeof signal === 'object' && signal !== null
    && typeof (signal as { aborted?: unknown }).aborted === 'boolean'
    && typeof (signal as { addEventListener?: unknown }).addEventListener === 'function';
  if (!hasCwd && !hasSession && !hasSignal) return {};
  return {
    ...(hasCwd ? { cwd: cwd as string } : {}),
    ...(hasSession ? { sessionId: sessionId as string } : {}),
    ...(hasSignal ? { signal: signal as AbortSignal } : {}),
  };
}

/** 工具注册面。结构类型:本包不依赖宿主的 tools 包(见 COMPATIBILITY)。 */
export interface ToolsLike {
  /** 注册一个工具,返回幂等 disposer。 */
  register(tool: InvestActionToolDefinition): () => void;
}

/** 工具的调用参数。 */
export interface InvestActionArgs {
  /** 动作名。 */
  readonly name: string;
  /** 动作参数;缺省 `{}`。 */
  readonly args?: Record<string, unknown>;
}

/** 工具名 —— 面向 agent 的常量,改它等于换接口。 */
export const TOOL_NAME = 'invest_action';

/** 工具描述。写死「先 list_actions」,因为能力只能从清单里发现。 */
export const TOOL_DESCRIPTION =
  '调用 dsh-invest 的一个动作。先用 {"name":"list_actions"} 查看动作、参数 schema 与可用路径,再调用具体动作;画布没打开时清单里的 autoOpen 会告诉你要去哪个路径。';

/** 每个失败码的一句人话。类型保证封闭集合里一个都不缺。 */
const FAILURE_LINES: Readonly<Record<ActionErrorCode, string>> = {
  'bad-args': '参数不合法,请按 list_actions 里的 args 修正后重试',
  'action-unknown': '没有这个动作,先调用 list_actions 看看有哪些',
  'client-unavailable': '需要客户端页面,但现在没有页面连接;请先打开 dsh-invest 面板',
  'ui-not-ready': '目标页面还没就绪',
  'unknown-path': '这个部署里没有该路径,请从 paths 里选一个',
  timeout: '动作超时,状态未知:可能已经生效,请先读 revision 确认,不要直接重试',
  'engine-missing': '没有注册这个语言的脚本引擎,请安装引擎或换一条路径',
  'script-error': '脚本/动作执行失败,请按消息里的位置修正',
  'stale-revision': '要改的文档已经不是最新版本,请重读后在新版本上重做',
  superseded: '当前页面已被另一个标签页接管,请交给人工处理',
  'not-implemented': '这个动作尚未实现,不要重试',
};

/**
 * 把一次工具调用交给代理。
 * @param broker - 代理。
 * @param raw - 模型给的参数。
 * @param context - 本次调用的工作区上下文。
 * @returns 动作结果。
 */
export async function invoke(
  broker: Broker,
  raw: unknown,
  context?: ActionRunContext,
): Promise<ActionResult> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return failure('bad-args', '工具参数必须是对象');
  }
  const input = raw as Partial<InvestActionArgs>;
  if (typeof input.name !== 'string' || input.name.length === 0) {
    return failure('bad-args', '缺少动作名 name');
  }
  const args = input.args;
  if (args !== undefined && (typeof args !== 'object' || args === null || Array.isArray(args))) {
    return failure('bad-args', '动作参数 args 必须是对象');
  }
  if (input.name === 'list_actions') {
    // 起手式:发现清单的同时可以请客户端打开某个页面。导航失败不该让发现失败,
    // 所以 `openPath` 的结果不参与返回值 —— 清单本身就是这次调用的答案。
    // 注意清单返回的是**导航之前**的状态(`manifest.client.path` 不会同步变化):
    // 导航是异步的,页面会在之后用 ready 回报。
    // 清单与导航都只在**调用方会话**里找页面:别的会话的路径/动作不进这份答案。
    const autoOpenPath = args?.auto_open_path;
    if (typeof autoOpenPath === 'string') broker.openPath(autoOpenPath, context);
    return { ok: true, result: broker.manifest(context) };
  }
  return broker.dispatch(input.name, args ?? {}, context ?? {});
}

/** 结果正文最多带这么多字符;再长就截断,别把一次动作撑满模型上下文。 */
const MAX_RESULT_CHARS = 4000;

/**
 * 把结果正文压成一段可读、有界的文本。
 * @param value - `ActionResult.result`。
 * @returns 紧凑 JSON;序列化不了或过长时降级/截断。
 */
function preview(value: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(value) ?? String(value);
  } catch {
    // 循环引用之类:渲染不能把一次动作变成异常。
    text = String(value);
  }
  return text.length > MAX_RESULT_CHARS
    ? `${text.slice(0, MAX_RESULT_CHARS)}…(已截断)`
    : text;
}

/**
 * 业务拒绝的形状（订单门/风控/操作权回的都是它）。
 *
 * 这类结果是**工具调用成功、事情没成**：`ok:true` 只说明工具跑完了。渲染成
 * `完成({"ok":false,…})` 时，模型很容易只读开头就当成成功 —— 一次被风控拒掉的单
 * 会被它当成已成交。
 * @param value - `ActionResult.result`。
 * @returns 码与消息；不是业务拒绝时 undefined。
 */
function businessFailureOf(value: unknown): { code: string; message: string } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as { ok?: unknown; code?: unknown; message?: unknown };
  if (record.ok !== false) return undefined;
  const code = typeof record.code === 'string' ? record.code : 'rejected';
  const message = typeof record.message === 'string' ? record.message : '';
  return { code, message };
}

/**
 * 把结果渲染成会话里的一行。
 *
 * 失败也要能读:用户看到的是句子,不是对象。这也是失败码存在的意义 ——
 * 渲染不需要猜,按码说话即可。成功则必须把结果正文带出去:只有 `render` 的输出
 * 会到达模型,`execute` 的返回值它看不见(否则 `list_actions` 等于没查)。
 * @param result - 动作结果。
 * @returns 一行文本。
 */
export function renderResult(result: ActionResult): string {
  if (result.ok) {
    const rejected = businessFailureOf(result.result);
    // 业务拒绝单独一种前缀：与 `失败(码)`（工具/路由层出错）分开，模型才分得清
    // 「这次调用没跑成」和「跑成了但单子没过门」。
    if (rejected !== undefined) {
      const detail = rejected.message === '' ? '' : `:${rejected.message}`;
      return `未完成(${rejected.code})${detail}`;
    }
    const revision = result.revision === undefined ? '' : `revision ${result.revision}; `;
    return `完成(${revision}${preview(result.result)})`;
  }
  const retry = result.retryable ? '(可重试)' : '';
  return `失败(${result.code}):${FAILURE_LINES[result.code]}:${result.message}${retry}`;
}

/** 截图动作名。 */
const SCREENSHOT_ACTION = 'chart.screenshot';

/** 这个工具调用是不是截图。 */
function isScreenshotCall(args: unknown): boolean {
  return typeof args === 'object'
    && args !== null
    && (args as { name?: unknown }).name === SCREENSHOT_ACTION;
}

/**
 * 把截图 data URL 写成工作区里的 PNG。
 *
 * 为什么不在工具结果里直接回图片块:当前模型不接受 image content,一次截图就会
 * 让整轮请求在 transport 层断开。文件是**可查看**的产物,路径又小又不会污染上下文;
 * 要看图时由宿主/用户打开它,或交给能读图的工具。
 * @param dataUrl - `data:image/png;base64,...`。
 * @param dir - 截图目录(测试注入;缺省是 `cwd/.dsh-invest/screenshots`)。
 * @returns 文件路径与字节数;不是 PNG data URL 时 undefined。
 */
export async function saveScreenshot(
  dataUrl: string,
  dir: string,
): Promise<{ path: string; bytes: number } | undefined> {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (match === null) return undefined;
  const bytes = Buffer.from(match[1]!, 'base64');
  await mkdir(dir, { recursive: true });
  const path = join(dir, `chart-${Date.now()}.png`);
  await writeFile(path, bytes);
  return { path, bytes: bytes.byteLength };
}

/**
 * 把截图结果从 data URL 换成文件路径。
 * @param result - 动作结果。
 * @param dir - 截图目录。
 * @returns 替换后的结果;非截图/失败/非 PNG 原样返回。
 */
async function materializeScreenshot(
  result: ActionResult,
  dir: string,
): Promise<ActionResult> {
  if (!result.ok || typeof result.result !== 'object' || result.result === null) return result;
  const dataUrl = (result.result as { dataUrl?: unknown }).dataUrl;
  if (typeof dataUrl !== 'string') return result;
  try {
    const saved = await saveScreenshot(dataUrl, dir);
    return {
      ...result,
      result: saved === undefined
        ? { error: '截图不是 PNG data URL,未保存。' }
        : { path: saved.path, bytes: saved.bytes },
    };
  } catch (error) {
    return {
      ...result,
      result: { error: `截图保存失败:${error instanceof Error ? error.message : String(error)}` },
    };
  }
}

/** 注册工具的选项。 */
export interface RegisterToolOptions {
  /**
   * 固定截图目录(测试/无会话部署)。
   *
   * 省略时按**本次调用**的会话 cwd 解析成 `<cwd>/.dsh-invest/screenshots` ——
   * 不能用 apply 时的进程 cwd,那会让所有会话的截图落进同一个目录。
   */
  readonly screenshotDir?: string;
}

/**
 * 本次截图该落在哪个目录。
 *
 * 只在真的截图时才算:非截图动作不该因为「没有 cwd」多一条告警。
 * @param context - 本次调用的工作区上下文。
 * @returns 绝对目录。
 */
function screenshotDirOf(context: ActionRunContext): string {
  const cwd = context.cwd;
  if (cwd !== undefined && isAbsolute(cwd)) {
    return join(cwd, '.dsh-invest', 'screenshots');
  }
  console.warn(
    '[dsh-invest] 截图目录回退到 process.cwd():调用方没有带会话 cwd,截图可能落在错误的位置。',
  );
  return join(process.cwd(), '.dsh-invest', 'screenshots');
}

/**
 * 注册工具。
 * @param tools - 工具注册面。
 * @param broker - 代理。
 * @param options - 截图目录等注入。
 * @returns 幂等 disposer。
 */
export function registerInvestActionTool(
  tools: ToolsLike,
  broker: Broker,
  options: RegisterToolOptions = {},
): () => void {
  return tools.register({
    name: TOOL_NAME,
    description: TOOL_DESCRIPTION,
    parameters: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', description: '动作名,例如 chart.run_script' },
        args: {
          type: 'object',
          description: '动作参数,缺省为空对象;list_actions 可带 auto_open_path 请求打开某个页面',
          properties: {
            auto_open_path: {
              type: 'string',
              description: '仅 list_actions:导航到该路径(发现调用,不执行任何动作)',
            },
          },
        },
      },
    },
    output: {
      schema: { type: 'object' },
      // 宿主签名是 `(本次工具参数, 执行结果)`;截图在 execute 里已落盘,这里只回文本。
      render: (_args: unknown, value: unknown) => [
        { type: 'text', text: renderResult(value as ActionResult) },
      ],
    },
    execute: async (args: unknown, exec?: ToolRunContextLike) => {
      const context = actionContextOf(exec);
      const result = await invoke(broker, args, context);
      if (!isScreenshotCall(args)) return result;
      return materializeScreenshot(result, options.screenshotDir ?? screenshotDirOf(context));
    },
  });
}
