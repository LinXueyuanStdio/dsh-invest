import { kindOfExecutor, kindOfExecutorId, marketSegmentOf } from './execution-kind.ts';
import { parseExecutorId } from '../../shared/trading/executor-id.ts';
import type { ExecutionMode, TradingAccount } from '../../shared/trading/index.ts';
import type { ExecutorFactory as LegacyExecutorFactory, TradingExecutor } from './executors.ts';

export interface ExecutionKindRule {
  readonly pluginId: string;
  readonly marketType?: string;
  readonly kind: string;
}

export interface OpenedExecution {
  readonly trading: TradingExecutor;
  readonly tradingAccount: TradingAccount;
}

export function marketTypeOf(factory: LegacyExecutorFactory): string | undefined {
  return factory.marketType ?? marketSegmentOf(factory.id);
}

function pluginOf(factory: LegacyExecutorFactory): string {
  return factory.venue ?? parseExecutorId(factory.id).venue;
}

function modeOf(factory: LegacyExecutorFactory): ExecutionMode | undefined {
  return factory.mode ?? parseExecutorId(factory.id).mode;
}

export function kindOfExecution(factory: LegacyExecutorFactory, rules: readonly ExecutionKindRule[]): string | undefined {
  const pluginId = pluginOf(factory);
  const market = marketTypeOf(factory);
  const matches = rules.filter((rule) => rule.pluginId === pluginId
    && (rule.marketType === undefined || rule.marketType === market));
  const fromRules = matches.find((rule) => rule.marketType !== undefined)?.kind ?? matches[0]?.kind;
  if (fromRules !== undefined) return fromRules;
  // 显式 marketType 是权威；没有它才回退到 id 段（旧插件）。
  return factory.marketType === undefined
    ? kindOfExecutorId(factory.id)
    : kindOfExecutor({ marketType: factory.marketType, venue: pluginId });
}

/**
 * 执行器的对外身份（venue + kind）。
 *
 * 注册表里有执行器就用它的显式字段；没有（旧会话、已卸载插件）才拆 id，
 * 两者都拿不到 venue 时返回 undefined —— 调用方据此失败，不要写 `'unknown'`。
 * @param registry - 只读执行器表。
 * @param executorId - 执行器 id。
 * @returns 身份；无法确定时为 undefined。
 */
export function executorIdentityOf(
  registry: { get(id: string): TradingExecutor | undefined },
  executorId: string,
): { readonly venue: string; readonly kind: string } | undefined {
  const executor = registry.get(executorId);
  const parsed = parseExecutorId(executorId);
  // 没有模式前缀的串不是执行器 id（裸 venue、账户 id），不要拿整串当 venue。
  const venue = executor?.venue ?? (parsed.mode === undefined ? '' : parsed.venue);
  if (venue === '') return undefined;
  return {
    venue,
    kind: executor?.marketType === undefined
      ? kindOfExecutorId(executorId)
      : kindOfExecutor({ marketType: executor.marketType, venue }),
  };
}

export function legacyFactoryOf(
  factories: readonly LegacyExecutorFactory[],
  rules: readonly ExecutionKindRule[],
  entry: { readonly executorId?: string; readonly pluginId: string; readonly kind: string; readonly mode: ExecutionMode },
): LegacyExecutorFactory | undefined {
  return factories.find((factory) => factory.id === entry.executorId && modeOf(factory) === entry.mode)
    ?? factories.find((factory) => pluginOf(factory) === entry.pluginId
      && kindOfExecution(factory, rules) === entry.kind
      && modeOf(factory) === entry.mode);
}
