/**
 * 对账解决策略：差异出现后由谁接手。
 *
 * 与风控规则同一条路线（`risk.ts`）：策略上选一个 id，配置随策略落盘，
 * 判定时只读策略自己的配置。区别是风控拦在**下单前**，这里只处理**事后**
 * 已经落盘的差异 —— 它不改写历史，只决定「记录 / 叫醒 agent / 暂停」。
 *
 * 三个语义写死在这里：
 *  - 未知 id 一律回落 `record`：差异照常落盘，不因为一个拼错的 id 静默叫醒别人；
 *  - 只有 `auto-review` 会主动发 prompt，其余策略最多只写 assigned 行；
 *  - `halt` 在写差异的同时拉总闸，但**不**自动恢复 —— 恢复是人的决定。
 *
 * @module dsh-invest/host/trading/reconcile-policy
 */

import type { ReconcilePolicyConfig, ReconcilePolicyTarget } from '../../shared/trading/index.ts';

/** 内置策略 id。 */
export const RECONCILE_POLICY_IDS = ['record', 'auto-review', 'halt'] as const;
export type ReconcilePolicyId = (typeof RECONCILE_POLICY_IDS)[number];

/** 没有选策略时的默认值。 */
export const DEFAULT_RECONCILE_POLICY_ID: ReconcilePolicyId = 'record';

/** 一条对账策略。 */
export interface ReconcilePolicy {
  readonly id: ReconcilePolicyId;
  /** 人读名字；缺省时界面退回 id。 */
  readonly label: string;
  readonly description: string;
  readonly builtin: true;
}

/** 内置策略清单。顺序即界面顺序。 */
export const RECONCILE_POLICIES: readonly ReconcilePolicy[] = Object.freeze([
  {
    id: 'record',
    label: 'Record only',
    description: '只把差异写进执行会话；派给绑定的 agent 但不发消息，等它自己看到。',
    builtin: true,
  },
  {
    id: 'auto-review',
    label: 'Auto review',
    description: '差异出现时给绑定的 agent 会话发一条 prompt，让它按会话记录处理；可以指定后台新起一个会话。',
    builtin: true,
  },
  {
    id: 'halt',
    label: 'Pause and wait',
    description: '差异出现时先拉下总闸（新开仓被拒），把差异交给绑定的 agent，由人决定何时恢复。',
    builtin: true,
  },
] as const satisfies readonly ReconcilePolicy[]);

/** 这条策略的判定结果。 */
export interface ReconcilePolicyPlan {
  readonly policy: ReconcilePolicy;
  /** 差异交给谁：`current` = 已绑定的 agent 会话；`new` = 后台新会话。 */
  readonly target: ReconcilePolicyTarget;
  /** 是否写 `reconcile/assigned`。 */
  readonly assign: boolean;
  /** 是否真的给 agent 发 prompt。 */
  readonly notify: boolean;
  /** 是否拉总闸。 */
  readonly halt: boolean;
}

/** 未知 id 回落默认；返回的永远是清单里的一条。 */
export function reconcilePolicyOf(id: string | undefined): ReconcilePolicy {
  const found = RECONCILE_POLICIES.find((policy) => policy.id === id);
  return found ?? RECONCILE_POLICIES[0]!;
}

/**
 * 把策略 id + 配置折成一次判定。
 *
 * `record` 仍然写 assigned（与人读界面里的「agent 任务」一致），只是不叫醒；
 * 这是旧行为的延续 —— 只有 `auto-review` 才新增了「主动发 prompt」。
 * @param id - 策略 id（未知回落 `record`）。
 * @param config - 策略自己的配置。
 * @returns 判定结果。
 */
export function planReconcile(id: string | undefined, config: ReconcilePolicyConfig | undefined): ReconcilePolicyPlan {
  const policy = reconcilePolicyOf(id);
  const target: ReconcilePolicyTarget = config?.target === 'new' ? 'new' : 'current';
  if (policy.id === 'auto-review') {
    return { policy, target, assign: true, notify: true, halt: false };
  }
  if (policy.id === 'halt') {
    // 暂停也要让人看得见：写 assigned + 发一条 prompt，避免总闸拉下后没人知道。
    return { policy, target: 'current', assign: true, notify: true, halt: true };
  }
  return { policy, target, assign: true, notify: false, halt: false };
}
