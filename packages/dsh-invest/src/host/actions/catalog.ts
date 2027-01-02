/**
 * 动作目录和 Agent 调用采集。会话归属、持久化与分页由 session-traces 处理。
 * @module dsh-invest/host/actions/catalog
 */

import type { ActionResult, InvestActionInfo } from '../../shared/actions.ts';
import type { ActionRegistry } from '../../shared/actions/registry.ts';
import { actionDetailOf, type ActionCatalogEntry } from './args.ts';
import type { ActionManifest } from './broker.ts';
import {
  actionContextOf,
  type InvestActionToolDefinition,
  type ToolsLike,
} from './tool.ts';

export { actionDetailOf, type ActionCatalogEntry };

/** 一次调用「事情做成了没有」。 */
export type ActionTraceOutcome = 'ok' | 'rejected' | 'failed';

/** 一次调用的诊断元数据。只保留键名与被提交的动作名。 */
export interface ActionTrace {
  /** 调用开始时间（`Date.now()`）。 */
  readonly at: number;
  /** `invest_action` 的 `args.name`；缺名时是 `'(no name)'`。 */
  readonly action: string;
  /** 元操作（`list_actions` / `view_action` / `read_result`）。 */
  readonly meta: boolean;
  /** 业务是否做成；风控/订单门的拒绝是 `rejected`。 */
  readonly outcome: ActionTraceOutcome;
  /** `rejected` / `failed` 的失败码。 */
  readonly code?: string;
  /** 墙钟耗时（含截图落盘）。 */
  readonly ms: number;
  /** 调用方 agent 会话；没有会话线索时缺席。 */
  readonly sessionId?: string;
  /** 策略身份来自已鉴权的执行器入口，和 Agent 分开命名。 */
  readonly strategySessionId?: string;
  readonly executorSessionId?: string;
  /** 动作参数对象的顶层键名（排序、截断）。 */
  readonly argKeys: readonly string[];
  /** executor.submit 的动作名，不包含动作参数。 */
  readonly operation?: string;
  readonly payload?: string;
}

/** 当前页面（agent 会话）的 ready 状态。 */
export interface ActionCatalogClient {
  readonly connected: boolean;
  readonly paths: readonly string[];
  readonly path?: string;
  readonly sessionId?: string;
  readonly workspace?: string;
}

/** 目录响应里与版本无关的部分。 */
export interface ActionCatalogPayload {
  readonly client: ActionCatalogClient;
  readonly actions: readonly ActionCatalogEntry[];
}

/** 每条痕迹最多保留的参数键数。 */
export const ACTION_ARG_KEY_LIMIT = 20;
/** 单个参数键名的最大长度。 */
export const ACTION_ARG_KEY_MAX_LENGTH = 40;

/**
 * 只取参数对象的顶层键名。
 *
 * 用键名而不是 `Object.keys` 的原始顺序：同一组参数在两次调用里应该得到同一形状。
 * 值一律不返回 —— 那是凭据与业务数据的入口。
 * @param args - 动作参数（未知输入）。
 * @returns 排序、去空、截断后的键名。
 */
export function argKeysOf(args: unknown): readonly string[] {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return [];
  return Object.keys(args)
    .filter((key) => key !== '')
    .sort()
    .slice(0, ACTION_ARG_KEY_LIMIT)
    .map((key) => key.slice(0, ACTION_ARG_KEY_MAX_LENGTH));
}

/** 业务拒绝的形状（工具成功、事情没成）。 */
function businessFailureOf(value: unknown): { code: string } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as { ok?: unknown; code?: unknown };
  if (record.ok !== false) return undefined;
  return { code: typeof record.code === 'string' ? record.code : 'rejected' };
}

/**
 * 把工具结果折成「事情做成没有」。
 * @param result - 工具结果信封。
 * @returns outcome 与失败码。
 */
export function traceOutcomeOf(result: ActionResult): { outcome: ActionTraceOutcome; code?: string } {
  if (!result.ok) return { outcome: 'failed', code: result.code };
  const rejection = businessFailureOf(result.result);
  return rejection === undefined ? { outcome: 'ok' } : { outcome: 'rejected', code: rejection.code };
}

/**
 * 包住 `tools.register`：每次 `execute` 记一条痕迹。
 *
 * 只在工具成功返回后记录，异常则记 `failed` 后原样抛出；记录本身绝不改变结果。
 * @param tools - 宿主的 tools 注册面。
 * @param beginAgent - 在动作开始前确定本次调用所属的执行会话。
 * @returns 同一个注册面，但 `execute` 被包装。
 */
export function withActionTrace(
  tools: ToolsLike,
  beginAgent: (agentSessionId?: string, cwd?: string) => Promise<(entry: ActionTrace) => unknown>,
): ToolsLike {
  return {
    register(tool: InvestActionToolDefinition): () => void {
      const wrapped: InvestActionToolDefinition = {
        ...tool,
        execute: async (args, exec) => {
          const payload = typeof args === 'object' && args !== null
            ? args as { readonly name?: unknown; readonly args?: unknown }
            : undefined;
          const rawName = typeof payload?.name === 'string' ? payload.name : '';
          const context = actionContextOf(exec);
          const onTrace = await beginAgent(context.sessionId, context.cwd).catch(() => undefined);
          const started = Date.now();
          const operation = rawName === 'executor.submit' && typeof payload?.args === 'object' && payload.args !== null
            ? (payload.args as Record<string, unknown>)['actionName'] : undefined;
          const target = rawName.startsWith('executor.') && typeof payload?.args === 'object' && payload.args !== null
            ? (payload.args as Record<string, unknown>)['executorSessionId'] : undefined;
          const record = async (outcome: ActionTraceOutcome, code?: string): Promise<void> => {
            try {
              await onTrace?.({
                at: started,
                action: rawName === '' ? '(no name)' : rawName,
                meta: rawName === 'list_actions' || rawName === 'view_action' || rawName === 'read_result',
                outcome,
                ...(code === undefined ? {} : { code }),
                ms: Date.now() - started,
                ...(typeof target === 'string' && target ? { executorSessionId: target } : {}),
                ...(context.sessionId === undefined ? {} : { sessionId: context.sessionId }),
                argKeys: argKeysOf(payload?.args),
                ...(typeof operation === 'string' && /^[a-zA-Z0-9_.:-]{1,120}$/.test(operation) ? { operation } : {}),
              });
            } catch {
              // Diagnostics must not turn an already submitted operation into a failed tool call.
            }
          };
          try {
            const result = await tool.execute(args, exec);
            const { outcome, code } = traceOutcomeOf(result);
            await record(outcome, code);
            return result;
          } catch (error) {
            const code = typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string'
              ? (error as { code: string }).code
              : undefined;
            await record('failed', code);
            throw error;
          }
        },
      };
      return tools.register(wrapped);
    },
  };
}

/** 动作目录的读侧。 */
export interface ActionCatalogSource {
  /** 目录：没有 session 时 host-only。 */
  catalog(sessionId?: string): ActionCatalogPayload;
  /** 接上 broker 的 manifest（只影响带 session 的目录请求）。 */
  bindClientManifest(manifest: (sessionId: string) => ActionManifest): void;
}

/** 构造参数。 */
export interface CreateActionCatalogSourceOptions {
  readonly hostActions: Pick<ActionRegistry, 'list'>;
  /** 详情投影；缺省 `actionDetailOf`。 */
  readonly detailOf?: (action: InvestActionInfo) => ActionCatalogEntry;
}

/**
 * 造一个 catalog source。
 * @param options - 宿主注册表与可选详情投影。
 * @returns 读侧。
 */
export function createActionCatalogSource(options: CreateActionCatalogSourceOptions): ActionCatalogSource {
  const detailOf = options.detailOf ?? actionDetailOf;
  let manifestFace: ((sessionId: string) => ActionManifest) | undefined;

  const hostOnly = (): ActionCatalogPayload => ({
    client: { connected: false, paths: [] },
    actions: options.hostActions.list()
      .filter((action) => action.side === 'host')
      .map((action) => detailOf(action)),
  });

  return {
    catalog(sessionId) {
      if (sessionId === undefined || manifestFace === undefined) return hostOnly();
      try {
        const manifest = manifestFace(sessionId);
        return {
          client: { ...manifest.client, paths: [...manifest.client.paths] },
          actions: manifest.actions.map((action) => detailOf(action)),
        };
      } catch {
        return hostOnly();
      }
    },
    bindClientManifest(manifest) {
      manifestFace = manifest;
    },
  };
}
