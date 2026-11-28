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
