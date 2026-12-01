/**
 * 自选文档 kind：一份工作区（或全局）自选，宿主在文件变化时推整份文档。
 *
 * 变更来源有两个：`WatchlistService.subscribe` 覆盖服务内写入，`watchScope` 覆盖
 * 另一个进程直接改 `watchlist.json`。两者都只触发一次去抖后的重读与推送。
 *
 * @module dsh-invest/host/mux/kinds/watchlist
 */

import type { KindInfo } from '../../../shared/mux/wire.ts';
import type { WatchlistHostService, WatchlistScope } from '../../../shared/watchlist.ts';
import type { MuxPlanner } from '../broker.ts';
import type { MuxHandle, MuxSink } from '../server.ts';

/** kind 目录项。 */
export const WATCHLIST_KIND_INFO: KindInfo = {
  id: 'watchlist',
  title: { zh: '自选文档', en: 'Watchlist document' },
  key: 'structured',
  delivery: 'latest',
  version: 1,
};

/** 归一后的 key。 */
export interface WatchlistKey {
  /** 只写全局自选时给 `global`；缺省按会话解析工作区。 */
  readonly scope?: 'global';
  /** 页面声明的工作区绝对路径；缺省按会话解析。 */
  readonly workspace?: string;
}

/** 规划器依赖。 */
export interface WatchlistPlannerOptions {
  readonly service: WatchlistHostService;
  /** 按浏览器会话解析工作区；给了显式路径时用它。 */
  readonly workspaceOf?: (sessionId: string | undefined, workspace?: string) => Promise<string | undefined>;
  /** 文件级变更监听（外部编辑）；服务内写入由 `service.subscribe` 覆盖。 */
  readonly watchScope?: (scope: WatchlistScope, listener: () => void) => () => void;
}

function badArgs(message: string): never {
  throw Object.assign(new Error(message), { code: 'bad-args' });
}

/**
 * 归一 key。
 * @param raw - 客户端给的值。
 * @returns 规整后的 key；非法时抛 `bad-args`。
 */
export function normalizeWatchlistKey(raw: unknown): WatchlistKey {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) badArgs('key 必须是对象');
  const row = raw as Record<string, unknown>;
  for (const key of Object.keys(row)) {
    if (key !== 'scope' && key !== 'workspace') badArgs(`未知字段 ${key}`);
  }
  if (row['scope'] !== undefined && row['scope'] !== 'global') badArgs('scope 只支持 global');
  const workspace = row['workspace'];
  if (workspace !== undefined && (typeof workspace !== 'string' || workspace.trim() === '')) {
    badArgs('workspace 必须是非空字符串');
  }
  return {
    ...(row['scope'] === 'global' ? { scope: 'global' as const } : {}),
    ...(workspace === undefined ? {} : { workspace: (workspace as string).trim() }),
  };
}

/**
 * 造自选文档规划器。
 * @param options - 服务、工作区解析与文件监听。
 * @returns 规划器。
 */
export function createWatchlistPlanner(options: WatchlistPlannerOptions): MuxPlanner {
  return async (request) => {
    const key = normalizeWatchlistKey(request.key);
    let scope: WatchlistScope;
    if (key.scope === 'global') {
      scope = { kind: 'global' };
    } else {
      let workspace: string | undefined;
      try {
        workspace = key.workspace === undefined
          ? await options.workspaceOf?.(request.sessionId)
          : await options.workspaceOf?.(request.sessionId, key.workspace);
      } catch {
        workspace = undefined;
      }
      if (workspace === undefined || workspace.trim() === '') {
        throw Object.assign(new Error('拿不到工作区，自选文档无法订阅'), { code: 'bad-args' });
      }
      scope = { kind: 'workspace', workspace };
    }
    const identity = ['watchlist', scope.kind, scope.kind === 'global' ? '' : scope.workspace].join('\u0000');

    return {
      identity,
      open: async (sink: MuxSink): Promise<MuxHandle> => {
        let stopped = false;
        let reading = false;
        let rerun = false;
        let debounce: ReturnType<typeof setTimeout> | undefined;

        const read = async (): Promise<void> => {
          if (stopped) return;
          if (reading) {
            rerun = true;
            return;
          }
          reading = true;
          try {
            const result = await options.service.get(scope);
            if (stopped) return;
            if (!result.ok) {
              sink.error('upstream-error', result.message);
              return;
            }
            sink.push({
              document: result.document,
              revision: result.document.revision,
              source: result.source,
            }, { asOf: Date.now() });
            sink.status('live');
          } finally {
            reading = false;
            if (rerun && !stopped) {
              rerun = false;
              void read();
            }
          }
        };

        const changed = (): void => {
          if (stopped || debounce !== undefined) return;
          debounce = setTimeout(() => {
            debounce = undefined;
            void read();
          }, 80);
        };

        const unsubscribe = options.service.subscribe(scope, changed);
        let unwatch = (): void => { /* 没有文件监听时无事可撤 */ };
        try {
          unwatch = options.watchScope?.(scope, changed) ?? unwatch;
        } catch {
          /* 目录监听不可用时仍保留服务内事件 */
        }
        void read();

        return {
          stop() {
            if (stopped) return;
            stopped = true;
            if (debounce !== undefined) {
              clearTimeout(debounce);
              debounce = undefined;
            }
            unsubscribe();
            unwatch();
          },
          refresh: () => { void read(); },
          mode: 'stream',
          intervalMs: 0,
        };
      },
    };
  };
}
