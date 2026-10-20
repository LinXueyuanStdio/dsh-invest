/**
 * 交易对象的规整与轻量校验。缺字段时给默认值，非法枚举/空 id 直接拒绝。
 * @module dsh-invest/shared/trading/schema
 */

import {
  DEFAULT_RISK_LIMITS,
  type AccountState,
  type ExecutionMode,
  type OrderIntent,
  type Strategy,
  type RiskLimits,
  type RiskMode,
  type RiskPolicyRef,
  type RunExecution,
  type RunStatus,
  type TradingAccount,
  type TradingRun,
} from './types.ts';

/** 解析结果。 */
export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

const EXECUTION_MODES: readonly ExecutionMode[] = ['paper', 'testnet', 'live'];
const RISK_MODES: readonly RiskMode[] = ['autonomous', 'human-approval'];
const RUN_STATUSES: readonly RunStatus[] = ['created', 'running', 'paused', 'stopped', 'interrupted'];
const ACCOUNT_STATES: readonly AccountState[] = ['connected', 'degraded', 'unauthorized', 'unreachable', 'read-only'];

/** 非空字符串。 */
function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** 非负有限数。 */
function amount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** 枚举收窄。 */
function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value as T : undefined;
}

/** 字符串数组。 */
function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim()) : [];
}

/** 规整硬上限。 */
export function normalizeRiskLimits(raw: unknown): RiskLimits {
  const value = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {};
  return {
    maxOrderNotional: amount(value.maxOrderNotional) ?? DEFAULT_RISK_LIMITS.maxOrderNotional,
    maxDailyNotional: amount(value.maxDailyNotional) ?? DEFAULT_RISK_LIMITS.maxDailyNotional,
    maxDailyOrders: amount(value.maxDailyOrders) ?? DEFAULT_RISK_LIMITS.maxDailyOrders,
    maxPositionNotional: amount(value.maxPositionNotional) ?? DEFAULT_RISK_LIMITS.maxPositionNotional,
    symbolAllowlist: strings(value.symbolAllowlist),
    ...(amount(value.maxLeverage) === undefined ? {} : { maxLeverage: amount(value.maxLeverage) }),
    reduceOnlyWhenStale: value.reduceOnlyWhenStale !== false,
    maxDailyLoss: amount(value.maxDailyLoss) ?? DEFAULT_RISK_LIMITS.maxDailyLoss,
    maxDrawdownPct: amount(value.maxDrawdownPct) ?? DEFAULT_RISK_LIMITS.maxDrawdownPct,
    pauseAfterConsecutiveLosses: amount(value.pauseAfterConsecutiveLosses) ?? DEFAULT_RISK_LIMITS.pauseAfterConsecutiveLosses,
    maxSlippageBps: amount(value.maxSlippageBps) ?? DEFAULT_RISK_LIMITS.maxSlippageBps,
  };
}

/** 规整账户。 */
export function parseAccount(raw: unknown): Parsed<TradingAccount> {
  if (typeof raw !== 'object' || raw === null) return { ok: false, message: 'account must be an object' };
  const value = raw as Record<string, unknown>;
  const id = text(value.id);
  const label = text(value.label);
  const executorId = text(value.executorId);
  const mode = oneOf(value.mode, EXECUTION_MODES);
  if (id === undefined) return { ok: false, message: 'account.id is required' };
  if (label === undefined) return { ok: false, message: 'account.label is required' };
  if (executorId === undefined) return { ok: false, message: 'account.executorId is required' };
  if (mode === undefined) return { ok: false, message: 'account.mode is invalid' };
  const state = oneOf(value.state, ACCOUNT_STATES);
  return {
    ok: true,
    value: {
      id,
      label,
      executorId,
      mode,
      limits: normalizeRiskLimits(value.limits),
      defaultRiskMode: oneOf(value.defaultRiskMode, RISK_MODES) ?? (mode === 'live' ? 'human-approval' : 'autonomous'),
      riskPolicyIds: strings(value.riskPolicyIds),
      createdAt: amount(value.createdAt) ?? 0,
      updatedAt: amount(value.updatedAt) ?? 0,
      ...(typeof value.credentialRef === 'object' && value.credentialRef !== null ? { credentialRef: value.credentialRef as TradingAccount['credentialRef'] } : {}),
      ...(amount(value.balance) === undefined ? {} : { balance: amount(value.balance) }),
      ...(state === undefined ? {} : { state }),
    },
  };
}

/** slug 规则：小写、数字、短横线；空结果拒绝。 */
export function slugOf(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  if (slug === '') throw new Error('slug is empty');
  return slug;
}

/** 规整 Strategy。 */
export function parseStrategy(raw: unknown): Parsed<Strategy> {
  if (typeof raw !== 'object' || raw === null) return { ok: false, message: 'strategy must be an object' };
  const value = raw as Record<string, unknown>;
  const id = text(value.id);
  const name = text(value.name);
  const slug = text(value.slug);
  if (id === undefined) return { ok: false, message: 'strategy.id is required' };
  if (name === undefined) return { ok: false, message: 'strategy.name is required' };
  if (slug === undefined || !/^[a-z0-9][a-z0-9-]{2,48}$/.test(slug)) {
    return { ok: false, message: 'strategy.slug is invalid' };
  }
  const description = text(value.description);
  const tags = strings(value.tags);
  const sourceIds = strings(value.sourceIds);
  const riskPolicyIds = [...new Set(strings(value.riskPolicyIds))];
  const riskMode = oneOf(value.riskMode, ['autonomous', 'human-approval'] as const);
  // 只有真的写了对象才规整:缺省不该被默认限额「补全」成一份用户没填过的配置。
  const riskLimits = typeof value.riskLimits === 'object' && value.riskLimits !== null
    ? normalizeRiskLimits(value.riskLimits)
    : undefined;
  return {
    ok: true,
    value: {
      id,
      slug,
      name,
      createdAt: amount(value.createdAt) ?? 0,
      updatedAt: amount(value.updatedAt) ?? 0,
      // 三个可选字段都「有才带上」:空标签与空说明在详情页会变成空块,
      // 而缺省才是「没写」。
      ...(description === undefined ? {} : { description }),
      ...(tags.length === 0 ? {} : { tags }),
      ...(sourceIds.length === 0 ? {} : { sourceIds }),
      ...(riskPolicyIds.length === 0 ? {} : { riskPolicyIds }),
      ...(riskMode === undefined ? {} : { riskMode }),
      ...(riskLimits === undefined ? {} : { riskLimits }),
      ...(text(value.attachedSessionId) === undefined ? {} : { attachedSessionId: text(value.attachedSessionId) }),
    },
  };
}

/**
 * 规整执行目标。
 *
 * 回测没有账户；实盘类必须有一个账户。这里刻意不接受「三个平行字段」
 * （kind + accountId + executionMode）—— 它们可以互相矛盾。
 * @param raw - 执行目标原文。
 * @returns 收窄后的执行目标。
 */
export function parseExecution(raw: unknown): Parsed<RunExecution> {
  if (typeof raw !== 'object' || raw === null) return { ok: false, message: 'run.execution is required' };
  const value = raw as Record<string, unknown>;
  if (value.kind === 'backtest') {
    const initialCash = amount(value.initialCash);
    if (initialCash === undefined || initialCash <= 0) return { ok: false, message: 'run.execution.initialCash must be positive' };
    const engineId = text(value.engineId);
    return { ok: true, value: { kind: 'backtest', initialCash, ...(engineId === undefined ? {} : { engineId }) } };
  }
  const kind = oneOf(value.kind, EXECUTION_MODES);
  const accountId = text(value.accountId);
  if (kind === undefined) return { ok: false, message: 'run.execution.kind is invalid' };
  if (accountId === undefined) return { ok: false, message: 'run.execution.accountId is required' };
  return { ok: true, value: { kind, accountId } };
}

/** 数据来源快照；只有 providerId，形状不对就当没写。 */
function provenanceOf(raw: unknown): { providerId?: string } | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const providerId = text((raw as Record<string, unknown>).providerId);
  return providerId === undefined ? undefined : { providerId };
}

/** 规整 Run。 */
export function parseRun(raw: unknown): Parsed<TradingRun> {
  if (typeof raw !== 'object' || raw === null) return { ok: false, message: 'run must be an object' };
  const value = raw as Record<string, unknown>;
  const id = text(value.id);
  const slug = text(value.slug);
  const name = text(value.name);
  const strategyId = text(value.strategyId);
  const execution = parseExecution(value.execution);
  const riskMode = oneOf(value.riskMode, RISK_MODES);
  if (id === undefined) return { ok: false, message: 'run.id is required' };
  if (slug === undefined || !/^[a-z0-9][a-z0-9-]{2,48}$/.test(slug)) return { ok: false, message: 'run.slug is invalid' };
  if (name === undefined) return { ok: false, message: 'run.name is required' };
  if (strategyId === undefined) return { ok: false, message: 'run.strategyId is required' };
  if (!execution.ok) return { ok: false, message: execution.message };
  if (riskMode === undefined) return { ok: false, message: 'run.riskMode is invalid' };
  const provenance = provenanceOf(value.provenance);
  const policies: RiskPolicyRef[] = Array.isArray(value.riskPolicies)
    ? value.riskPolicies
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .map((item) => ({
        id: text(item.id) ?? '',
        ...(text(item.version) === undefined ? {} : { version: text(item.version) }),
        ...(text(item.configHash) === undefined ? {} : { configHash: text(item.configHash) }),
      }))
      .filter((item) => item.id !== '')
    : [];
  return {
    ok: true,
    value: {
      id,
      slug,
      name,
      strategyId,
      execution: execution.value,
      sessionId: text(value.sessionId) ?? '',
      status: oneOf(value.status, RUN_STATUSES) ?? 'created',
      riskMode,
      riskPolicies: policies,
      createdAt: amount(value.createdAt) ?? 0,
      ...(value.riskLimitsSnapshot === undefined ? {} : { riskLimitsSnapshot: normalizeRiskLimits(value.riskLimitsSnapshot) }),
      ...(provenance === undefined ? {} : { provenance }),
      ...(value.killSwitch === true ? { killSwitch: true } : {}),
      ...(amount(value.startedAt) === undefined ? {} : { startedAt: amount(value.startedAt) }),
      ...(amount(value.stoppedAt) === undefined ? {} : { stoppedAt: amount(value.stoppedAt) }),
    },
  };
}

/** 规整订单意图。 */
export function parseOrderIntent(raw: unknown): Parsed<OrderIntent> {
  if (typeof raw !== 'object' || raw === null) return { ok: false, message: 'intent must be an object' };
  const value = raw as Record<string, unknown>;
  const clientOrderId = text(value.clientOrderId);
  const runId = text(value.runId);
  const accountId = text(value.accountId);
  const instrumentId = text(value.instrumentId);
  const side: 'buy' | 'sell' | undefined = value.side === 'buy' || value.side === 'sell' ? value.side : undefined;
  const type = value.type === undefined
    ? 'limit' as const
    : value.type === 'limit' || value.type === 'market' ? value.type : undefined;
  const qty = amount(value.qty);
  const limitPrice = amount(value.limitPrice);
  const referencePrice = amount(value.referencePrice);
  if (clientOrderId === undefined) return { ok: false, message: 'intent.clientOrderId is required' };
  if (runId === undefined) return { ok: false, message: 'intent.runId is required' };
  if (accountId === undefined) return { ok: false, message: 'intent.accountId is required' };
  if (instrumentId === undefined) return { ok: false, message: 'intent.instrumentId is required' };
  if (side === undefined) return { ok: false, message: 'intent.side is invalid' };
  if (type === undefined) return { ok: false, message: 'intent.type must be limit or market' };
  if (qty === undefined || qty <= 0) return { ok: false, message: 'intent.qty must be positive' };
  if (type === 'limit' && (limitPrice === undefined || limitPrice <= 0)) {
    return { ok: false, message: 'intent.limitPrice must be positive' };
  }
  if (type === 'market' && (referencePrice === undefined || referencePrice <= 0)) {
    return { ok: false, message: 'intent.referencePrice must be positive' };
  }
  const common = {
    clientOrderId,
    runId,
    accountId,
    instrumentId,
    side,
    qty,
    basis: text(value.basis) ?? '',
    ...(value.reduceOnly === true ? { reduceOnly: true } : {}),
  };
  return type === 'limit'
    ? { ok: true, value: { ...common, type, limitPrice: limitPrice as number } }
    : { ok: true, value: { ...common, type, referencePrice: referencePrice as number } };
}
