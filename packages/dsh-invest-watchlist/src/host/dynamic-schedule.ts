/**
 * 把动态分组接到 core 的定时任务面：每个分组一条 driven schedule。
 *
 * 以前是客户端在面板可见时用 `setTimeout` 排下一次；面板一关就停表。现在
 * `dueAt` / `run` 都在宿主进程里，core 的调度器负责到点调用，面板是否打开
 * 与刷新无关。core 的列表会把这些 schedule 作为 owner 为
 * `dsh-invest-watchlist` 的只读条目交给「我的 → 自动化任务」，因此每个自选
 * 分组以及它的下次时点、上次结果都能在那里查到。
 *
 * 只读文档决定排期：`autoRefresh` 关掉时 `dueAt` 返回 undefined（状态显示
 * 暂停），分组被删掉时对应 schedule 撤销。
 *
 * @module dsh-invest-watchlist/host/dynamic-schedule
 */

import type {
  DrivenSchedule,
  InvestScheduleService,
  ScheduleRunView,
  ScheduleStatus,
} from 'dsh-invest';
import type {
  WatchlistDocument,
  WatchlistDynamicGroup,
  WatchlistHostService,
  WatchlistGroup,
  WatchlistScope,
} from 'dsh-invest/client/service';

/** 双语文案。 */
type Bilingual = { readonly zh: string; readonly en: string };

/** 一个动态分组连同它所在的作用域。 */
interface DynamicEntry {
  readonly scheduleId: string;
  readonly groupId: string;
  readonly scope: WatchlistScope;
  readonly name: string;
  readonly intervalSec: number;
  readonly autoRefresh: boolean;
  readonly lastRunAt?: number;
  readonly lastStatus?: string;
  readonly lastError?: string;
}

/** 运行中的排期表：路由发现新工作区时把作用域交给它。 */
export interface DynamicSchedules {
  /** 登记一个作用域；已在表里的重复调用无副作用。 */
  track(scope: WatchlistScope): void;
  /** 撤销全部定义与订阅。 */
  dispose(): void;
}

/** 依赖。 */
export interface DynamicScheduleOptions {
  readonly service: Pick<WatchlistHostService, 'get' | 'subscribe'>;
  readonly scheduler: Pick<InvestScheduleService, 'define' | 'touch'>;
  /** 到点后真正跑一次选股；由 host 入口用同一套 `runDynamic` 依赖提供。 */
  readonly runGroup: (scope: WatchlistScope, groupId: string) => Promise<void>;
  readonly workspaces?: { list?(): readonly { readonly path?: unknown }[] };
  /** 一次选股可能包含模型调用，留足余量。 */
  readonly timeoutMs?: number;
  readonly warn?: (message: string) => void;
}

/** 分组作用域的稳定键。 */
function scopeKey(scope: WatchlistScope): string {
  return scope.kind === 'global' ? 'global' : `workspace:${scope.workspace}`;
}

/** 作用域的展示名（当前只在日志里用）。 */
function scopeLabel(scope: WatchlistScope): string {
  return scope.kind === 'global' ? 'global' : scope.workspace;
}

/** 间隔文案。 */
function intervalText(seconds: number): Bilingual {
  const value = Math.max(1, Math.round(seconds));
  if (value >= 86_400) {
    const days = Math.round(value / 86_400);
    return { zh: `每 ${String(days)} 天`, en: `Every ${String(days)}d` };
  }
  if (value >= 3_600) {
    const hours = Math.round(value / 3_600);
    return { zh: `每 ${String(hours)} 小时`, en: `Every ${String(hours)}h` };
  }
  if (value >= 60) {
    const minutes = Math.round(value / 60);
    return { zh: `每 ${String(minutes)} 分钟`, en: `Every ${String(minutes)}m` };
  }
  return { zh: `每 ${String(value)} 秒`, en: `Every ${String(value)}s` };
}

/** 分组稳定键；作用域参与，避免两个工作区里的同名分组撞 id。 */
function scheduleIdOf(scope: WatchlistScope, groupId: string): string {
  return `watchlist:dynamic:${scopeKey(scope)}:${groupId}`;
}

/** 从文档里取出所有动态分组。 */
function entriesOf(
  documents: ReadonlyMap<string, WatchlistDocument>,
  scopes: ReadonlyMap<string, WatchlistScope>,
): DynamicEntry[] {
  const entries: DynamicEntry[] = [];
  for (const [key, document] of documents) {
    const scope = scopes.get(key);
    if (scope === undefined) continue;
    for (const group of document.groups) {
      const dynamic = group.dynamic;
      if (dynamic === undefined) continue;
      entries.push(entryOf(scope, group, dynamic));
    }
  }
  return entries;
}

/** 一个分组 → 一条排期所需的数据。 */
function entryOf(
  scope: WatchlistScope,
  group: WatchlistGroup,
  dynamic: WatchlistDynamicGroup,
): DynamicEntry {
  return {
    scheduleId: scheduleIdOf(scope, group.id),
    groupId: group.id,
    scope,
    name: group.name.trim() === '' ? '动态分组' : group.name,
    intervalSec: dynamic.intervalSec,
    autoRefresh: dynamic.autoRefresh,
    ...(dynamic.lastRunAt === undefined ? {} : { lastRunAt: dynamic.lastRunAt }),
    ...(dynamic.lastStatus === undefined ? {} : { lastStatus: dynamic.lastStatus }),
    ...(dynamic.lastError === undefined ? {} : { lastError: dynamic.lastError }),
  };
}

/** 上次结果；没有跑过就是 undefined。 */
function lastRunOf(entry: DynamicEntry | undefined): ScheduleRunView | undefined {
  if (entry?.lastRunAt === undefined) return undefined;
  return {
    at: new Date(entry.lastRunAt).toISOString(),
    ok: entry.lastStatus !== 'error',
    ...(entry.lastError === undefined ? {} : { error: entry.lastError }),
  };
}

/** 分组状态。失败优先于暂停，让自动刷新坏掉时不会看起来像用户主动关的。 */
function statusOf(entry: DynamicEntry | undefined): ScheduleStatus {
  if (entry === undefined) return 'ended';
  if (entry.lastStatus === 'error') return 'error';
  return entry.autoRefresh ? 'active' : 'paused';
}

/**
 * 声明每个动态分组的 driven schedule，并跟随自选文档增删改。
 *
 * 返回的句柄既要在卸载时撤销，也要接收路由后续发现的工作区。
 * @param options - 自选服务、core 调度器、到点执行器、工作区列表。
 * @returns 排期表句柄。
 */
export function driveDynamicGroups(options: DynamicScheduleOptions): DynamicSchedules {
  const { service, scheduler, runGroup, workspaces, warn } = options;
  const timeoutMs = options.timeoutMs ?? 10 * 60_000;

  const scopes = new Map<string, WatchlistScope>();
  scopes.set('global', { kind: 'global' });
  let listed: readonly { readonly path?: unknown }[] = [];
  try {
    listed = workspaces?.list?.() ?? [];
  } catch (error) {
    warn?.(`列工作区失败，动态分组只显示全局: ${String(error)}`);
  }
  for (const entry of listed) {
    if (typeof entry.path !== 'string' || entry.path === '') continue;
    const scope: WatchlistScope = { kind: 'workspace', workspace: entry.path };
    scopes.set(scopeKey(scope), scope);
  }

  const documents = new Map<string, WatchlistDocument>();
  const current = new Map<string, DynamicEntry>();
  /** 由本模块创建的定义；signature 变化（名字/周期）时重建。 */
  const definitions = new Map<string, { readonly dispose: () => void; readonly signature: string }>();
  /** 最近一次尝试启动的时刻，避免一次迟到的失败把 due 留在过去。 */
  const lastAttemptAt = new Map<string, number>();
  const unsubs: Array<() => void> = [];
  let disposed = false;

  const makeSchedule = (entry: DynamicEntry): DrivenSchedule => {
    const { scheduleId } = entry;
    const scope = entry.scope.kind === 'global'
      ? { kind: 'global' as const }
      : { kind: 'workspace' as const, root: entry.scope.workspace };
    return {
      id: scheduleId,
      owner: 'dsh-invest-watchlist',
      origin: 'plugin',
      title: { zh: entry.name, en: entry.name },
      cadence: intervalText(entry.intervalSec),
      scope,
      timeoutMs,
      dueAt(now) {
        const live = current.get(scheduleId);
        if (live === undefined || !live.autoRefresh) return undefined;
        const previous = Math.max(live.lastRunAt ?? 0, lastAttemptAt.get(scheduleId) ?? 0);
        return previous === 0 ? now : previous + Math.max(1, live.intervalSec) * 1_000;
      },
      async run(input) {
        if (input.signal.aborted) return { ok: false, code: 'aborted' };
        lastAttemptAt.set(scheduleId, Date.now());
        try {
          const live = current.get(scheduleId);
          if (live === undefined) return { ok: false, code: 'not-found', error: '动态分组已不存在' };
          if (!live.autoRefresh) return { ok: true };
          await runGroup(live.scope, live.groupId);
          return { ok: true };
        } catch (error) {
          return { ok: false, code: 'handler-failed', error: messageOf(error) };
        } finally {
          lastAttemptAt.set(scheduleId, Date.now());
        }
      },
      status: () => statusOf(current.get(scheduleId)),
      lastRun: () => lastRunOf(current.get(scheduleId)),
    };
  };

  /** 用最新文档对齐定义；只重建名字/周期变化的那几条。 */
  const reconcile = (): void => {
    if (disposed) return;
    const entries = entriesOf(documents, scopes);
    current.clear();
    const desired = new Map<string, DynamicEntry>();
    for (const entry of entries) {
      current.set(entry.scheduleId, entry);
      desired.set(entry.scheduleId, entry);
    }
    for (const [id, definition] of definitions) {
      if (desired.has(id)) continue;
      definitions.delete(id);
      lastAttemptAt.delete(id);
      try { definition.dispose(); } catch { /* 已清理 */ }
    }
    for (const [id, entry] of desired) {
      const signature = `${entry.name}\u0000${String(entry.intervalSec)}`;
      const existing = definitions.get(id);
      if (existing?.signature === signature) continue;
      if (existing !== undefined) {
        definitions.delete(id);
        try { existing.dispose(); } catch { /* 已清理 */ }
      }
      try {
        definitions.set(id, { dispose: scheduler.define(makeSchedule(entry)), signature });
      } catch (error) {
        warn?.(`动态分组排期注册失败(${scopeLabel(entry.scope)} / ${entry.name}): ${String(error)}`);
      }
    }
    for (const id of [...lastAttemptAt.keys()]) {
      if (!desired.has(id)) lastAttemptAt.delete(id);
    }
    scheduler.touch();
  };

  const refresh = async (key: string, scope: WatchlistScope): Promise<void> => {
    try {
      const read = await service.get(scope);
      if (disposed || !read.ok) return;
      documents.set(key, read.document);
      reconcile();
    } catch (error) {
      warn?.(`读取动态分组失败(${scopeKey(scope)}): ${String(error)}`);
    }
  };

  /** 登记一个作用域：工作区可能在插件启动之后才出现。 */
  const track = (scope: WatchlistScope): void => {
    if (disposed) return;
    const key = scopeKey(scope);
    if (scopes.has(key)) return;
    scopes.set(key, scope);
    void refresh(key, scope);
    try {
      unsubs.push(service.subscribe(scope, () => { void refresh(key, scope); }));
    } catch (error) {
      warn?.(`订阅动态分组失败(${key}): ${String(error)}`);
    }
  };

  for (const [key, scope] of scopes) {
    void refresh(key, scope);
    try {
      unsubs.push(service.subscribe(scope, () => { void refresh(key, scope); }));
    } catch (error) {
      warn?.(`订阅动态分组失败(${key}): ${String(error)}`);
    }
  }

  return {
    track,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const definition of definitions.values()) {
        try { definition.dispose(); } catch { /* 已清理 */ }
      }
      definitions.clear();
      current.clear();
      lastAttemptAt.clear();
      for (const unsubscribe of unsubs.splice(0)) {
        try { unsubscribe(); } catch { /* 已清理 */ }
      }
      scheduler.touch();
    },
  };
}

/** 错误文本。 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
