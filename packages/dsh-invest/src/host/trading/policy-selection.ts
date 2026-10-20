/**
 * 把一个 Run 引用的风控策略解析成注册表里的实例。
 *
 * 两条边界写死在这里:
 *  - `core:limits` 是隐式基线,永远第一条;注册表里没有它就直接拒绝,而不是「少一道风控」;
 *  - 任何被引用的 id 不在册都抛 `risk-policy-missing`,fail closed。
 *
 * refs 里的 version 只是创建时冻结的审计信息:注册表没有历史版本,启动时应用当前实例。
 * @module dsh-invest/host/trading/policy-selection
 */

import type { RiskPolicyRef } from '../../shared/trading/index.ts';
import type { RiskPolicy } from './risk.ts';

const CORE_ID = 'core:limits';

/** 取核心策略;没有它说明部署坏了,不能继续。 */
function coreOf(policies: readonly RiskPolicy[]): RiskPolicy {
  const core = policies.find((policy) => policy.id === CORE_ID);
  if (core === undefined) throw new Error('risk-policy-missing');
  return core;
}

/** 一条策略 → 一条可冻结的引用。 */
function refOf(policy: RiskPolicy): RiskPolicyRef {
  return { id: policy.id, ...(policy.version === undefined ? {} : { version: policy.version }) };
}

/**
 * 策略 id 列表 → 冻结的 refs(核心在前、去重)。
 *
 * 回测的调用方传空列表:它不下单,不应该被一个已卸载的执行策略挡住。
 * @param policyIds - 策略声明的额外策略 id。
 * @param policies - 当前注册表。
 * @returns 可直接写进 checkpoint 的 refs。
 */
export function resolvePolicyRefs(policyIds: readonly string[], policies: readonly RiskPolicy[]): readonly RiskPolicyRef[] {
  const core = coreOf(policies);
  const refs: RiskPolicyRef[] = [refOf(core)];
  const seen = new Set<string>([core.id]);
  for (const raw of policyIds) {
    const id = raw.trim();
    if (id === '' || seen.has(id)) continue;
    const policy = policies.find((item) => item.id === id);
    if (policy === undefined) throw new Error('risk-policy-missing');
    seen.add(id);
    refs.push(refOf(policy));
  }
  return refs;
}

/**
 * Run 的 refs → 实际参与判定的策略(核心在前、去重)。
 *
 * 即使 refs 里漏了核心也补上:旧 checkpoint 或人工改坏的数据不能把基线关掉。
 * @param refs - Run 创建时冻结的引用。
 * @param policies - 当前注册表。
 * @returns 订单门要用的策略列表。
 */
export function resolvePolicies(refs: readonly RiskPolicyRef[], policies: readonly RiskPolicy[]): readonly RiskPolicy[] {
  const core = coreOf(policies);
  const selected: RiskPolicy[] = [core];
  const seen = new Set<string>([core.id]);
  for (const ref of refs) {
    if (ref.id === '' || seen.has(ref.id)) continue;
    const policy = policies.find((item) => item.id === ref.id);
    if (policy === undefined) throw new Error('risk-policy-missing');
    seen.add(ref.id);
    selected.push(policy);
  }
  return selected;
}
