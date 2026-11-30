/**
 * 应用内置周期任务的声明注册表。
 *
 * 归属：这是 `dsh-invest-schedule` 自己的服务面（`ctx.investSchedule.declare`），
 * 不是 core 的注册表。应用插件通过 `ctx.inject(['investSchedule'], ...)` 提交声明，
 * 与 DSH 里「能力由插件提供服务、消费者动态注入」同一条路。core 只在自己的
 * catalog 装配处可选地注入本服务，没装 schedule 时目录照常刷新，只是不展示。
 *
 * 声明不创建 timer、不写磁盘、不重试。调度与失败处理仍归 owner；这里只把
 * 「下次何时、上次结果、当前状态」折成页面能读的投影。
 *
 * @module dsh-invest-schedule/host/declared
 */

import type {
  BilingualText,
  DeclaredScheduleChild,
  DeclaredScheduleDetail,
  DeclaredScheduleRun,
  DeclaredScheduleStatus,
  DeclaredScheduleSummary,
} from '../shared/declared.ts';

/** 声明者提交的形状。方法是读取时求值，不是快照。 */
export interface ScheduleDeclaration {
  /** 稳定 id；建议 `<owner>:<kind>[:<scope>]`。 */
  readonly id: string;
  /** 归属包名；页面按它分组，也用它回答「由谁管理」。 */
  readonly owner: string;
  readonly title: BilingualText;
  readonly cadence: BilingualText;
  status(): DeclaredScheduleStatus;
  nextAt(): string | undefined;
  lastRun?(): DeclaredScheduleRun | undefined;
  children?(): readonly DeclaredScheduleChild[];
  runNow?(): Promise<DeclaredScheduleRun>;
  pause?(): Promise<void>;
  resume?(): Promise<void>;
}

/** 声明注册表。 */
export interface DeclarationRegistry {
  /**
   * 提交一条声明。
   * @param declaration - 声明。
   * @returns 撤销函数；幂等，且只在「现在挂着的还是这一条」时才删。
   */
  declare(declaration: ScheduleDeclaration): () => void;
  /** 当前声明（注册顺序）。 */
  list(): readonly ScheduleDeclaration[];
  /** 订阅注册/撤销。 */
  subscribe(listener: () => void): () => void;
  /** 清空并通知；之后的撤销调用无害。 */
  dispose(): void;
}

const STATUSES: ReadonlySet<string> = new Set(['active', 'paused', 'ended', 'disabled', 'error']);

/** 一段双语文本必须是两个非空字符串。 */
function textOf(value: unknown, field: string): BilingualText {
  if (typeof value !== 'object' || value === null) throw new Error(`${field} 必须是双语文本`);
  const record = value as { zh?: unknown; en?: unknown };
  if (typeof record.zh !== 'string' || record.zh.trim() === ''
    || typeof record.en !== 'string' || record.en.trim() === '') {
    throw new Error(`${field} 的 zh/en 都必须是非空字符串`);
  }
  return { zh: record.zh, en: record.en };
}

/** 校验一条声明。坏声明在注册时就抛，不等到页面读取。 */
function validate(declaration: ScheduleDeclaration): ScheduleDeclaration {
  if (typeof declaration !== 'object' || declaration === null) throw new Error('声明必须是对象');
  if (typeof declaration.id !== 'string' || declaration.id.trim() === '') throw new Error('声明 id 不能为空');
  if (declaration.id.length > 200) throw new Error('声明 id 不能超过 200 字符');
  if (typeof declaration.owner !== 'string' || declaration.owner.trim() === '') throw new Error('声明 owner 不能为空');
  if (typeof declaration.status !== 'function') throw new Error('声明缺少 status()');
  if (typeof declaration.nextAt !== 'function') throw new Error('声明缺少 nextAt()');
  textOf(declaration.title, 'title');
  textOf(declaration.cadence, 'cadence');
  for (const method of ['lastRun', 'children', 'runNow', 'pause', 'resume'] as const) {
    const value = declaration[method];
    if (value !== undefined && typeof value !== 'function') throw new Error(`声明字段 ${method} 必须是函数`);
  }
  return declaration;
}

/** 一条声明注册表。同 id 抛错；撤销按身份检查；通知逐 listener 隔离。 */
export function createDeclarationRegistry(): DeclarationRegistry {
  const items = new Map<string, ScheduleDeclaration>();
  const listeners = new Set<() => void>();
  let disposed = false;

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        /* 订阅者抛错不带走注册表 */
      }
    }
  };

  return {
    declare(declaration) {
      if (disposed) throw new Error('schedule declarations 已经释放');
      const valid = validate(declaration);
      if (items.has(valid.id)) throw new Error(`声明 id '${valid.id}' 已经注册过了`);
      items.set(valid.id, valid);
      notify();
      return () => {
        if (items.get(valid.id) !== valid) return;
        items.delete(valid.id);
        notify();
      };
    },
    list() {
      return disposed ? [] : [...items.values()];
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      items.clear();
      notify();
      listeners.clear();
    },
  };
}

/** 读一个可能抛错的声明方法；抛错时用兜底值。 */
function safely<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

/** 状态归一；不认识的取值按 error，避免界面拿到未定义的 key。 */
function statusOf(value: unknown): DeclaredScheduleStatus {
  return typeof value === 'string' && STATUSES.has(value) ? value as DeclaredScheduleStatus : 'error';
}

/** 一次运行的投影；字段不全就丢弃。 */
function runOf(value: DeclaredScheduleRun | undefined): DeclaredScheduleRun | undefined {
  if (value === undefined || typeof value.at !== 'string' || typeof value.ok !== 'boolean') return undefined;
  return {
    at: value.at,
    ok: value.ok,
    ...(typeof value.durationMs === 'number' ? { durationMs: value.durationMs } : {}),
    ...(typeof value.error === 'string' ? { error: value.error } : {}),
  };
}

/** 子项的投影。 */
function childOf(child: DeclaredScheduleChild): DeclaredScheduleChild {
  const nextAt = typeof child.nextAt === 'string' && child.nextAt !== '' ? child.nextAt : undefined;
  return {
    id: child.id,
    title: child.title,
    status: statusOf(child.status),
    ...(child.cadence === undefined ? {} : { cadence: child.cadence }),
    ...(nextAt === undefined ? {} : { nextAt }),
    ...(child.lastRun === undefined ? {} : { lastRun: child.lastRun }),
    ...(child.detail === undefined ? {} : { detail: child.detail }),
  };
}

/**
 * 把一条声明折成列表行。
 * @param declaration - 已注册的声明。
 * @returns 列表行；读取中抛错的方法各自降级。
 */
export function summaryOf(declaration: ScheduleDeclaration): DeclaredScheduleSummary {
  const status = statusOf(safely(() => declaration.status(), 'error'));
  const nextAt = safely(() => declaration.nextAt(), undefined);
  const lastRun = declaration.lastRun === undefined
    ? undefined
    : safely(() => runOf(declaration.lastRun?.()), undefined);
  const childrenCount = declaration.children === undefined
    ? undefined
    : safely(() => declaration.children?.().length, undefined);
  return {
    id: declaration.id,
    owner: declaration.owner,
    title: declaration.title,
    cadence: declaration.cadence,
    status,
    ...(typeof nextAt === 'string' && nextAt !== '' ? { nextAt } : {}),
    ...(lastRun === undefined ? {} : { lastRun }),
    ...(childrenCount === undefined ? {} : { childrenCount }),
  };
}

/**
 * 把一条声明折成详情。
 * @param declaration - 已注册的声明。
 * @returns 详情；`children()` 抛错时给出空表与 error 说明。
 */
export function detailOf(declaration: ScheduleDeclaration): DeclaredScheduleDetail {
  const summary = summaryOf(declaration);
  if (declaration.children === undefined) return { declaration: summary, children: [] };
  try {
    return { declaration: summary, children: declaration.children().map(childOf) };
  } catch (error) {
    return {
      declaration: summary,
      children: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
