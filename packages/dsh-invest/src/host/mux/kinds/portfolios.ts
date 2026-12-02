/**
 * 组合视图 kind：一个工作区的账户/策略切片，宿主侧派生后按变更推送。
 *
 * 身份只含**工作区与刷新周期**：页面 id、订阅 id 都不进身份，两个窗口看同一份组合
 * 必须命中一条上游。`refreshSec` 是宿主重读上游的周期，也是两帧之间的最小间隔 ——
 * 组合里的现价与未实现盈亏会随行情自己动，不能等写入事件。
 *
 * @module dsh-invest/host/mux/kinds/portfolios
 */

import type { KindInfo } from '../../../shared/mux/wire.ts';
import type { MuxPlanner } from '../broker.ts';
import type { MuxHandle, MuxSink } from '../server.ts';

/** kind 目录项。 */
export const PORTFOLIOS_KIND_INFO: KindInfo = {
  id: 'portfolios',
  title: { zh: '组合视图', en: 'Portfolios' },
  key: 'structured',
  delivery: 'latest',
  version: 1,
};

/** 归一后的 key。 */
export interface PortfoliosKey {
  /** 重读周期（秒）；宿主按它轮询，不会比它更快。 */
  readonly refreshSec: number;
  /** 页面声明的工作区绝对路径；缺省按会话解析。 */
  readonly workspace?: string;
}

/** 订阅工厂的入参。 */
export interface PortfoliosSubscriptionInput {
  readonly refreshSec: number;
  readonly workspace: string;
  readonly emit: (frame: unknown, meta: { readonly asOf: number }) => void;
  readonly status?: (state: 'live' | 'retrying' | 'down') => void;
  readonly error: (code: string, message: string) => void;
}

/** 订阅工厂的句柄。 */
export interface PortfoliosSubscriptionHandle {
  stop(): void;
  refresh?(): void;
  readonly mode: 'stream' | 'poll';
  readonly intervalMs: number;
}

/** 订阅工厂。 */
export type PortfoliosSubscriptionFactory = (
  input: PortfoliosSubscriptionInput,
) => PortfoliosSubscriptionHandle;

/** 构造参数。 */
export interface PortfoliosPlannerOptions {
  /** 按浏览器会话解析工作区；给了显式路径时用它。组合读路径需要它。 */
  readonly workspaceOf?: (sessionId: string | undefined, workspace?: string) => Promise<string | undefined>;
  /** 订阅工厂；生产实现是 `createPortfolioSubscription`。 */
  readonly openSubscription?: PortfoliosSubscriptionFactory;
}

/** 节流值域：与资产页偏好一致（1..300 秒）。 */
const REFRESH_SEC_MIN = 1;
const REFRESH_SEC_MAX = 300;
const DEFAULT_REFRESH_SEC = 5;

function badArgs(message: string): never {
  throw Object.assign(new Error(message), { code: 'bad-args' });
}

/**
 * 归一 portfolios 的 key。
 * @param raw - 客户端给的原始值。
 * @returns 规整后的 key；非法时抛 `bad-args`。
 */
export function normalizePortfoliosKey(raw: unknown): PortfoliosKey {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) badArgs('key 必须是对象');
  const row = raw as Record<string, unknown>;
  for (const key of Object.keys(row)) {
    if (key !== 'refreshSec' && key !== 'workspace') badArgs(`未知字段 ${key}`);
  }
  const rawWorkspace = row['workspace'];
  if (rawWorkspace !== undefined && (typeof rawWorkspace !== 'string' || rawWorkspace.trim() === '')) {
    badArgs('workspace 必须是非空字符串');
  }
  const value = row['refreshSec'];
  if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value))) {
    badArgs('refreshSec 必须是数字');
  }
  const refreshSec = value === undefined
    ? DEFAULT_REFRESH_SEC
    : Math.min(REFRESH_SEC_MAX, Math.max(REFRESH_SEC_MIN, Math.round(value)));
  return {
    refreshSec,
    ...(rawWorkspace === undefined ? {} : { workspace: rawWorkspace.trim() }),
  };
}

/**
 * 造 portfolios 规划器。
 * @param options - 工作区解析与订阅工厂。
 * @returns 规划器。
 */
export function createPortfoliosPlanner(options: PortfoliosPlannerOptions): MuxPlanner {
  return async (request) => {
    const key = normalizePortfoliosKey(request.key);
    let workspace: string | undefined;
    try {
      workspace = key.workspace === undefined
        ? await options.workspaceOf?.(request.sessionId)
        : await options.workspaceOf?.(request.sessionId, key.workspace);
    } catch {
      workspace = undefined;
    }
    if (workspace === undefined || workspace.trim() === '') {
      throw Object.assign(new Error('拿不到工作区，组合视图无法订阅'), { code: 'bad-args' });
    }
    const intervalMs = key.refreshSec * 1_000;
    const identity = ['portfolios', workspace, String(intervalMs)].join('\u0000');

    return {
      identity,
      open: async (sink: MuxSink): Promise<MuxHandle> => {
        if (options.openSubscription === undefined) {
          throw Object.assign(new Error('组合订阅没有上游'), { code: 'internal' });
        }
        const handle = options.openSubscription({
          refreshSec: key.refreshSec,
          workspace,
          emit: (frame, meta) => { sink.push(frame, meta); },
          status: (state) => sink.status(state),
          error: (code, message) => sink.error(code, message),
        });
        return {
          stop: () => handle.stop(),
          ...(handle.refresh === undefined ? {} : { refresh: () => { handle.refresh?.(); } }),
          mode: handle.mode,
          intervalMs: handle.intervalMs,
        };
      },
    };
  };
}
