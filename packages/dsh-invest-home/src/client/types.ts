/**
 * 浏览器半的宿主类型最小重述(不 value-import 任何 `@deepseek-ai/*` 包)。
 *
 * 与核心同一条纪律:声明过的面不等于存在的面。每个面在使用点都要再证一次形状
 * (见 `services.ts`),证不过就当没有这个能力。
 *
 * `ctx.invest` / 导航页 props 的类型来自核心的 type-only 入口
 * (`dsh-invest/client/service`),产物里一行都不剩。
 *
 * @module dsh-invest-home/client/types
 */

import type { InvestNavRegistry } from 'dsh-invest/client/service';
import type { HomeLayoutPatch, HomeLayoutSnapshot } from '../host/registry.ts';
import type { InvestHomeRegistry as InvestHomeAccountRegistry } from './account.ts';

export type {
  InvestNavEntry,
  InvestNavPageProps,
  InvestNavRegistry,
  InvestScope,
  InvestWorkbenchServiceLike,
} from 'dsh-invest/client/service';

/**
 * 首页真正用到的核心面:**导航组**。
 *
 * 比整张 `InvestWorkbenchServiceLike` 窄得多 —— 首页不需要窗口/图表/自选,把它们
 * 写进形状会让「核心老一点」误判成「没有导航能力」。
 */
export interface InvestNavFace {
  readonly features: readonly string[];
  readonly nav: InvestNavRegistry;
}

/**
 * 席位系统。
 *
 * 比核心的 `SlotsLike` 多两件事:
 *  · `entries(name)` —— 首页是**自己**渲染 tab 的,所以必须读账本;
 *  · `subscribe(name, fn)` —— 账本变了要重画(下游插件可能在首页挂载之后才注册)。
 * 两者都标可选:旧宿主没有时退化为「只读一次、不跟随变化」,而不是空白。
 *
 * 注册 spec 里只有 `priority` 参与读取语义(slots.ts 的三处读取都取最小的一条,
 * 缺省按 0);它埋在这个 `Record<string, unknown>` 里,类型系统表达不了,
 * 所以写在这里 —— 下游改这个字段之前该知道它有意义。
 */
export interface SlotsLike {
  inject(name: string, fn: () => (() => void) | void): () => void;
  register(spec: Record<string, unknown>, component: unknown): () => void;
  entries?(name: string): unknown;
  subscribe?(name: string, listener: () => void): () => void;
}

/** 语言快照。 */
export interface LocaleSnapshot {
  active: string;
  revision?: number;
}

/** 语言服务面。 */
export interface LocaleFace {
  register(namespace: string, dicts: Record<string, Record<string, string>>): () => void;
  bind(namespace: string): (key: string, params?: Record<string, string | number>) => string;
  getSnapshot(): LocaleSnapshot;
  subscribe(listener: () => void): () => void;
}

/** 通知面(只声明用到的字段)。 */
export interface NotificationsLike {
  notify(input: { title: string; body?: string; level?: 'info' | 'success' | 'warning' | 'error' }): unknown;
}

/** 浏览器插件 context 的最小切面。 */
export interface ClientCtx {
  effect(fn: () => (() => void) | void, label?: string): void;
  get?(name: string): unknown;
  provide?(name: string, value: unknown): void;
  on?(event: string, listener: (...args: unknown[]) => void): () => void;
  inject?(
    deps: readonly string[],
    fn: (injected: { get(name: string): unknown }) => (() => void) | void,
  ): { dispose?: () => void } | void;
  slots?: SlotsLike;
  locale?: LocaleFace;
}

/**
 * 一个发现/搜索结果的来源(Task 17 的搜索浮层按 `order` 取第一个可用的)。
 *
 * 结果形状由 Task 17 定义:这里只声明协议,避免首页现在就长出一份结果模型。
 */
export interface InvestHomeSearchProvider {
  /** 稳定 id(诊断用;重复注册会被拒绝)。 */
  readonly id: string;
  /** 小的先赢;平手保持注册顺序。 */
  readonly order?: number;
  /** 提供方名字(空态/诊断)。写成函数才会跟随语言。 */
  label(): string;
  /** 查询;必须响应 `AbortSignal`。 */
  search(query: string, signal: AbortSignal): Promise<readonly unknown[]>;
}

/**
 * `ctx.investHome` 的完整服务面。
 *
 * 账号协议保持不变(下游一直在用),新增的是发现面/布局/搜索这三件本轮才出现的
 * 能力。`features` 只增不减:消费方用 `includes()` 探测,删一项等于让旧界面静默降级。
 */
export interface InvestHomeService extends InvestHomeAccountRegistry {
  /** 能力清单:`cards` / `cardDetails` / `surfaces` / `search` / `layout`。 */
  readonly features: readonly string[];
  /** 订阅发现页布局(内部就是 `dsh-invest-home:layout` 控制 dataset)。 */
  subscribeLayout(listener: () => void): () => void;
  /** 保存布局:布局的唯一写路径(一次 `PUT`)。 */
  saveLayout(patch: HomeLayoutPatch): Promise<HomeLayoutSnapshot>;
  /** 注册搜索来源;返回幂等 disposer。 */
  registerSearch(provider: InvestHomeSearchProvider): () => void;
}

/** `ctx.investHome` 的旧名字。下游一直从 service 入口拿它,能力只增不减。 */
export type InvestHomeRegistry = InvestHomeService;
