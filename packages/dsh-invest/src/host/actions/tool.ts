/**
 * `invest_action` —— agent 能看到的唯一工具。
 *
 * 做法刻意朴素:参数只有 `{ name, args }`,其余全靠 `list_actions` 在运行期发现。
 * 这样加一个能力不需要改工具描述,也就不需要让模型重新学会一个工具。
 *
 * @module dsh-invest/host/actions/tool
 */

import {
  failure,
  type ActionErrorCode,
  type ActionResult,
} from '../../shared/actions.ts';
import type { Broker } from './broker.ts';

/** 工具渲染出的一段文本;形状对齐宿主的 content block。 */
export interface ToolTextBlock {
  readonly type: 'text';
  readonly text: string;
}

/** 工具结果里的图片块(Anthropic 形状:base64 source)。 */
export interface ToolImageBlock {
  readonly type: 'image';
  readonly source: {
    readonly type: 'base64';
    readonly media_type: 'image/png';
    readonly data: string;
  };
}

/** 工具结果的内容块(文本或图片)。 */
export type ToolContentBlock = ToolTextBlock | ToolImageBlock;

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
  execute(args: unknown): Promise<ActionResult>;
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
 * @returns 动作结果。
 */
export async function invoke(broker: Broker, raw: unknown): Promise<ActionResult> {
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
    const autoOpenPath = args?.auto_open_path;
    if (typeof autoOpenPath === 'string') broker.openPath(autoOpenPath);
    return { ok: true, result: broker.manifest() };
  }
  return broker.dispatch(input.name, args ?? {});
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
    const revision = result.revision === undefined ? '' : `revision ${result.revision}; `;
    return `完成(${revision}${preview(result.result)})`;
  }
  const retry = result.retryable ? '(可重试)' : '';
  return `失败(${result.code}):${FAILURE_LINES[result.code]}:${result.message}${retry}`;
}

/** 从 `chart.screenshot` 的成功结果里取 PNG data URL。 */
function screenshotOf(args: unknown, result: ActionResult): ToolImageBlock | undefined {
  if (!result.ok || typeof args !== 'object' || args === null) return undefined;
  if ((args as { name?: unknown }).name !== 'chart.screenshot') return undefined;
  const value = result.result;
  if (typeof value !== 'object' || value === null) return undefined;
  const dataUrl = (value as { dataUrl?: unknown }).dataUrl;
  if (typeof dataUrl !== 'string') return undefined;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (match === null) return undefined;
  return { type: 'image', source: { type: 'base64', media_type: 'image/png', data: match[1]! } };
}

/**
 * 把一次工具调用渲染成模型能看到的内容块。
 *
 * 截图动作返回图片块 + 一句摘要;其余动作维持一行文本。图片块不能在 `preview`
 * 里被 JSON 截断 —— 模型要的是像素,不是 base64 的前 4000 个字符。
 * @param args - 本次工具参数(用来识别动作)。
 * @param result - 动作结果。
 * @returns 内容块。
 */
export function renderContent(args: unknown, result: ActionResult): readonly ToolContentBlock[] {
  const image = screenshotOf(args, result);
  if (image === undefined) return [{ type: 'text', text: renderResult(result) }];
  const bytes = Math.round((image.source.data.length * 3) / 4);
  return [
    image,
    { type: 'text', text: `完成(截图 PNG,约 ${Math.round(bytes / 1024)} KB)` },
  ];
}

/**
 * 注册工具。
 * @param tools - 工具注册面。
 * @param broker - 代理。
 * @returns 幂等 disposer。
 */
export function registerInvestActionTool(tools: ToolsLike, broker: Broker): () => void {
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
      // 宿主签名是 `(本次工具参数, 执行结果)`;动作名在第一个参数里(截图要发图片块)。
      render: (args: unknown, value: unknown) => renderContent(args, value as ActionResult),
    },
    execute: async (args: unknown) => invoke(broker, args),
  });
}
