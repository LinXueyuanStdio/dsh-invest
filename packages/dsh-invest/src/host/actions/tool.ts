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
export interface ToolContentBlock {
  readonly type: 'text';
  readonly text: string;
}

/** 宿主 tools 服务要求的工具定义(只写本包用得到的部分)。 */
export interface InvestActionToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  readonly output: {
    readonly schema: Record<string, unknown>;
    render(value: unknown): readonly ToolContentBlock[];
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
    return { ok: true, result: broker.manifest() };
  }
  return broker.dispatch(input.name, args ?? {});
}

/**
 * 把结果渲染成会话里的一行。
 *
 * 失败也要能读:用户看到的是句子,不是对象。这也是失败码存在的意义 ——
 * 渲染不需要猜,按码说话即可。
 * @param result - 动作结果。
 * @returns 一行文本。
 */
export function renderResult(result: ActionResult): string {
  if (result.ok) {
    return result.revision === undefined ? '完成' : `完成(revision ${result.revision})`;
  }
  const retry = result.retryable ? '(可重试)' : '';
  return `失败(${result.code}):${FAILURE_LINES[result.code]}:${result.message}${retry}`;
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
        args: { type: 'object', description: '动作参数,缺省为空对象' },
      },
    },
    output: {
      schema: { type: 'object' },
      render: (value: unknown) => [{ type: 'text', text: renderResult(value as ActionResult) }],
    },
    execute: async (args: unknown) => invoke(broker, args),
  });
}
