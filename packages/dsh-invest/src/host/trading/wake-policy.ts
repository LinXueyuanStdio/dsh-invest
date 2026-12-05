/**
 * agent 订阅的「唤醒面」：哪些 kind 能订、哪些事件算事实。
 *
 * 一条订阅把帧折成一次注入；而投递本身也会往执行会话日志里写 `inject/*`。如果
 * 日志又是订阅的上游，就会「投递唤醒投递」自激。所以这里集中两条判据：
 *
 *  1. **页面投影不能给 agent**：`exec-view` / dataset `session-view` 的帧会随着
 *     每一次 append 变化（包括本次投递写下的记账事件），投回去必然自激；
 *  2. **只有事实能唤醒 agent**：投递记账、agent 工作痕迹、动作轨迹、venue 遥测与
 *     检查点都不是「世界里发生了什么」，它们要么是投递自己写的，要么 agent 已经
 *     从工具返回值同步拿到。
 *
 * 新增事件组必须在这里显式归类：`tests/host/trading/wake-policy.spec.ts` 会逐个
 * 比对 `EXECUTOR_EVENT_GROUPS`，漏一个就失败。新增 kind / dataset 同理。
 *
 * 页面走 mux 连接，不经过这里，仍然能看到完整日志（含 inject 与 action 行）。
 *
 * @module dsh-invest/host/trading/wake-policy
 */

import type { ExecutorEventGroup } from 'dsh-invest-executor-session-format';
import {
  SESSION_EXECUTION_EVENTS_DATASET_ID,
  SESSION_JOURNAL_DATASET_ID,
  SESSION_LIST_DATASET_ID,
  SESSION_VIEW_DATASET_ID,
} from '../../shared/invest/session.ts';
import type { KindId } from '../../shared/mux/wire.ts';
import { EXECUTOR_KIND_IDS, type ExecutorKindId } from '../mux/kinds/executor.ts';

/**
 * 能唤醒 agent 的事件组：会话生命周期、关联、调度/触发/周期、行情观察、策略与
 * 策略修订、风险/审批、订单/成交/盘口、对账、错误。它们都是「会话里发生的事实」，
 * 不会由一次投递本身写出来。
 */
export const WAKEABLE_GROUPS: ReadonlySet<ExecutorEventGroup> = new Set<ExecutorEventGroup>([
  'session', 'link', 'scheduler', 'trigger', 'cycle', 'market',
  'policy', 'risk', 'approval', 'order', 'fill', 'book', 'reconcile',
  'error', 'title', 'strategy',
] satisfies ExecutorEventGroup[]);

/**
 * 不能唤醒 agent 的事件组：
 *  - `inject`：投递自己写下的四态，回灌就是无限自激；
 *  - `agent`：turn 记录，是 agent 自己的工作痕迹；
 *  - `action`：action/call|result 轨迹，调用方已经同步拿到返回值；
 *  - `venue`：每次 venue 调用的遥测，是 order/query 的副作用；
 *  - `checkpoint` / `log`：日志内部维护。
 */
export const NON_WAKEABLE_GROUPS: ReadonlySet<ExecutorEventGroup> = new Set<ExecutorEventGroup>([
  'inject', 'agent', 'action', 'venue', 'checkpoint', 'log',
] satisfies ExecutorEventGroup[]);

/** 执行会话 kind 的 agent 准入；`Record<ExecutorKindId, …>` 让新增 kind 编译期就要求表态。 */
export const AGENT_KIND_DECISIONS: Readonly<Record<ExecutorKindId, 'allow' | 'deny'>> = {
  'exec-view': 'deny',
  'exec-journal': 'allow',
  'exec-equity': 'allow',
};

/**
 * 执行会话 dataset 的 agent 准入。`session-view` 与 `exec-view` 是同一份页面投影；
 * 其余三个都是事实流。
 */
export const AGENT_DATASET_DECISIONS = {
  [SESSION_VIEW_DATASET_ID]: 'deny',
  [SESSION_JOURNAL_DATASET_ID]: 'allow',
  [SESSION_EXECUTION_EVENTS_DATASET_ID]: 'allow',
  [SESSION_LIST_DATASET_ID]: 'allow',
} as const;

const EXECUTOR_KINDS: ReadonlySet<string> = new Set(EXECUTOR_KIND_IDS);

/** 类型名前缀；`plugin:foo` 没有 `/`，整串当组名，因此落不进任何可唤醒组。 */
function groupOf(type: string): string {
  const at = type.indexOf('/');
  return at <= 0 ? '' : type.slice(0, at);
}

/**
 * 这条日志事件能不能变成 agent 的唤醒消息。
 * @param type - 事件的完整类型（`fill/fill` 这类）。
 * @returns 属于可唤醒组时为 true；未知组、plugin 记录、畸形类型一律 false。
 */
export function isWakeableType(type: string): boolean {
  return WAKEABLE_GROUPS.has(groupOf(type) as ExecutorEventGroup);
}

function isWakeableEntry(entry: unknown): boolean {
  if (entry === null || typeof entry !== 'object') return false;
  const type = (entry as { type?: unknown }).type;
  return typeof type === 'string' && isWakeableType(type);
}

/**
 * 把订阅帧折成可投递的载荷；返回 undefined 表示这一帧不该投给 agent。
 *
 *  - 单条 `entry`：按 `isWakeableType` 过；
 *  - journal 首帧 `opened.entries`：逐条摘掉不可唤醒的条目（否则一次打开会把
 *    整段投递历史塞进同一条提示）；
 *  - 其它帧（行情、dataset 载荷）原样返回：它们不在执行会话日志上，不会自激。
 * @param payload - 订阅帧的原始载荷。
 * @returns 可投递的载荷；`undefined` = 吞掉这一帧。
 */
export function injectionPayloadOf(payload: unknown): unknown | undefined {
  if (payload === null || typeof payload !== 'object') return payload;
  const row = payload as Record<string, unknown>;
  if (row['type'] === 'entry' && !isWakeableEntry(row['entry'])) return undefined;
  if (row['type'] === 'opened' && Array.isArray(row['entries'])) {
    return { ...row, entries: row['entries'].filter((entry) => isWakeableEntry(entry)) };
  }
  return payload;
}

function isExecutorKind(kind: KindId): kind is ExecutorKindId {
  return EXECUTOR_KINDS.has(kind);
}

/**
 * agent 订阅端口的准入：返回说明即拒绝，`undefined` 表示放行。
 * @param kind - 已校验的 kind id。
 * @param key - 客户端给的原始 key（dataset 只在对象里看 `dataset`）。
 * @returns 拒绝原因；放行时 undefined。
 */
export function agentDenyOf(kind: KindId, key: unknown): string | undefined {
  if (isExecutorKind(kind) && AGENT_KIND_DECISIONS[kind] === 'deny') {
    return '执行视图是页面投影；agent 请订阅 exec-journal，或用 executor.snapshot 读快照';
  }
  if (kind !== 'dataset') return undefined;
  const dataset = key !== null && typeof key === 'object'
    ? (key as { dataset?: unknown }).dataset
    : undefined;
  if (typeof dataset !== 'string') return undefined;
  const decision = AGENT_DATASET_DECISIONS[dataset as keyof typeof AGENT_DATASET_DECISIONS];
  if (decision === 'deny') {
    return 'session-view 是页面投影；agent 请订阅 session-journal，或用 executor.snapshot 读快照';
  }
  return undefined;
}
