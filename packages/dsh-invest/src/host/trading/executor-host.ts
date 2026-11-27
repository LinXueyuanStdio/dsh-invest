import { kindOfExecutorId, marketSegmentOf } from './execution-kind.ts';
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

export function marketTypeOf(factoryId: string): string | undefined {
  return marketSegmentOf(factoryId);
}

function pluginOf(factory: LegacyExecutorFactory): string {
  return factory.venue ?? factory.id.split(':')[1] ?? '';
}

export function kindOfExecution(factory: LegacyExecutorFactory, rules: readonly ExecutionKindRule[]): string | undefined {
  const pluginId = pluginOf(factory);
  const market = marketTypeOf(factory.id);
  const matches = rules.filter((rule) => rule.pluginId === pluginId
    && (rule.marketType === undefined || rule.marketType === market));
  return matches.find((rule) => rule.marketType !== undefined)?.kind ?? matches[0]?.kind ?? kindOfExecutorId(factory.id);
}

export function legacyFactoryOf(
  factories: readonly LegacyExecutorFactory[],
  rules: readonly ExecutionKindRule[],
  entry: { readonly executorId?: string; readonly pluginId: string; readonly kind: string; readonly mode: ExecutionMode },
): LegacyExecutorFactory | undefined {
  return factories.find((factory) => factory.id === entry.executorId && (factory.mode ?? factory.id.split(':')[0]) === entry.mode)
    ?? factories.find((factory) => pluginOf(factory) === entry.pluginId
      && kindOfExecution(factory, rules) === entry.kind
      && (factory.mode ?? factory.id.split(':')[0]) === entry.mode);
}
