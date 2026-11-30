/**
 * 把动态分组投影到 core 的「应用内置」分节。
 *
 * 自动刷新由客户端在面板可见时调度；这里只读自选文档，给出状态、下次与
 * 每个分组的上次结果。一个聚合投影，children 是各作用域的动态分组。
 *
 * @module dsh-invest-watchlist/host/dynamic-schedule
 */

import type { InvestScheduleService } from 'dsh-invest';
import type { WatchlistDocument, WatchlistHostService, WatchlistScope } from 'dsh-invest/client/service';

/** 双语文案。 */
type Bilingual = { readonly zh: string; readonly en: string };

/** 任务状态。 */
type ScheduleStatusLike = 'active' | 'paused' | 'ended' | 'disabled' | 'error';

/** 投影子项（与 core 的 ScheduleChild 同形）。 */
interface ProjectionChild {
  readonly id: string;
  readonly title: Bilingual;
  readonly cadence?: Bilingual;
  readonly status: ScheduleStatusLike;
  readonly nextAt?: string;
  readonly lastRun?: { readonly at: string; readonly ok: boolean; readonly durationMs?: number; readonly error?: string };
  readonly detail?: Bilingual;
}

/** 只读投影（与 core 的 ScheduleProjection 同形）。 */
interface Projection {
  readonly id: string;
  readonly owner: string;
  readonly origin: 'built-in';
  readonly title: Bilingual;
  readonly cadence: Bilingual;
  status(): ScheduleStatusLike;
  nextAt(): string | undefined;
  lastRun?(): { readonly at: string; readonly ok: boolean; readonly durationMs?: number; readonly error?: string } | undefined;
  children?(): readonly ProjectionChild[];
}

/** 一个动态分组连同它所在的作用域。 */
interface DynamicEntry {
  readonly key: string;
  readonly id: string;
  readonly scope: WatchlistScope;
  readonly name: string;
  readonly intervalSec: number;
  readonly autoRefresh: boolean;
  readonly lastRunAt?: number;
  readonly lastStatus?: string;
  readonly lastError?: string;
}

/** 依赖。 */
export interface DynamicScheduleOptions {
  readonly service: Pick<WatchlistHostService, 'get' | 'subscribe'>;
  readonly scheduler: Pick<InvestScheduleService, 'declare' | 'touch'>;
  readonly workspaces?: { list?(): readonly { readonly path?: unknown }[] };
  readonly warn?: (message: string) => void;
}

/** 分组作用域的稳定键。 */
function scopeKey(scope: WatchlistScope): string {
  return scope.kind === 'global' ? 'global' : `workspace:${scope.workspace}`;
}

/** 作用域的展示名。 */
function scopeLabel(scope: WatchlistScope): Bilingual {
  if (scope.kind === 'global') return { zh: '全局', en: 'Global' };
  const base = scope.workspace.split('/').filter((part) => part !== '').pop() ?? scope.workspace;
  return { zh: base, en: base };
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

/** 分组状态。 */
function entryStatus(entry: DynamicEntry): ProjectionChild['status'] {
  if (entry.lastStatus === 'error') return 'error';
  return entry.autoRefresh ? 'active' : 'paused';
}

/** 分组下次触发。 */
function entryNext(entry: DynamicEntry, now: number): string | undefined {
  if (!entry.autoRefresh) return undefined;
  const at = (entry.lastRunAt ?? 0) + entry.intervalSec * 1_000;
  return new Date(Math.max(at, now)).toISOString();
}

/** 分组上次结果。 */
function entryLast(entry: DynamicEntry): ProjectionChild['lastRun'] | undefined {
  if (entry.lastRunAt === undefined) return undefined;
  return {
    at: new Date(entry.lastRunAt).toISOString(),
    ok: entry.lastStatus !== 'error',
    ...(entry.lastError === undefined ? {} : { error: entry.lastError }),
  };
}

/**
 * 声明动态分组投影，并在自选文档变化时刷新。
 * @param options - 自选服务、core 调度器与工作区列表。
 * @returns 撤销器。
 */
export function declareDynamicGroups(options: DynamicScheduleOptions): () => void {
  const { service, scheduler, workspaces, warn } = options;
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
  const unsubs: Array<() => void> = [];
  let declaration: (() => void) | undefined;
  let disposed = false;

  const entries = (): DynamicEntry[] => [...documents.entries()].flatMap(([key, document]) => {
    const scope = scopes.get(key);
    if (scope === undefined) return [];
    return document.groups.flatMap((group): DynamicEntry[] => {
      const dynamic = group.dynamic;
      if (dynamic === undefined) return [];
      return [{
        key,
        id: group.id,
        scope,
        name: group.name,
        intervalSec: dynamic.intervalSec,
        autoRefresh: dynamic.autoRefresh,
        ...(dynamic.lastRunAt === undefined ? {} : { lastRunAt: dynamic.lastRunAt }),
        ...(dynamic.lastStatus === undefined ? {} : { lastStatus: dynamic.lastStatus }),
        ...(dynamic.lastError === undefined ? {} : { lastError: dynamic.lastError }),
      }];
    });
  });

  const aggregateStatus = (): ScheduleStatusLike => {
    const all = entries();
    if (all.length === 0) return 'ended';
    if (all.some((entry) => entry.lastStatus === 'error')) return 'error';
    return all.some((entry) => entry.autoRefresh) ? 'active' : 'paused';
  };

  const aggregateNext = (): string | undefined => {
    const now = Date.now();
    const upcoming = entries()
      .map((entry) => entryNext(entry, now))
      .filter((value): value is string => value !== undefined)
      .sort();
    return upcoming[0];
  };

  const aggregateLast = (): ProjectionChild['lastRun'] | undefined => {
    const withRun = entries()
      .filter((entry): entry is DynamicEntry & { lastRunAt: number } => entry.lastRunAt !== undefined)
      .sort((left, right) => right.lastRunAt - left.lastRunAt);
    const latest = withRun[0];
    return latest === undefined ? undefined : entryLast(latest);
  };

  const children = (): ProjectionChild[] => entries().map((entry) => {
    const next = entryNext(entry, Date.now());
    const last = entryLast(entry);
    return {
      id: `${entry.key}:${entry.id}`,
      title: { zh: entry.name, en: entry.name },
      cadence: intervalText(entry.intervalSec),
      status: entryStatus(entry),
      ...(next === undefined ? {} : { nextAt: next }),
      ...(last === undefined ? {} : { lastRun: last }),
      detail: scopeLabel(entry.scope),
    };
  });

  const projection: Projection = {
    id: 'watchlist:dynamic-groups',
    owner: 'dsh-invest-watchlist',
    origin: 'built-in',
    title: { zh: '动态分组', en: 'Dynamic groups' },
    cadence: { zh: '面板可见时按分组间隔刷新', en: 'Refreshes per group while the panel is visible' },
    status: aggregateStatus,
    nextAt: aggregateNext,
    lastRun: aggregateLast,
    children,
  };

  const ensure = (): void => {
    if (disposed) return;
    if (entries().length === 0) {
      declaration?.();
      declaration = undefined;
      scheduler.touch();
      return;
    }
    if (declaration === undefined) declaration = scheduler.declare(projection);
    scheduler.touch();
  };

  const refresh = async (key: string, scope: WatchlistScope): Promise<void> => {
    try {
      const read = await service.get(scope);
      if (disposed || !read.ok) return;
      documents.set(key, read.document);
      ensure();
    } catch (error) {
      warn?.(`读取动态分组失败(${scopeKey(scope)}): ${String(error)}`);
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

  return () => {
    disposed = true;
    declaration?.();
    declaration = undefined;
    for (const unsubscribe of unsubs.splice(0)) {
      try { unsubscribe(); } catch { /* 已清理 */ }
    }
  };
}
