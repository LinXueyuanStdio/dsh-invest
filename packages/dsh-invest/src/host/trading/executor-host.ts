import type { ExecutorFactory as CoreExecutorFactory, ExecutorRegistry, PendingExecutorEvent } from 'dsh-invest-executor';
import { adaptTradingExecutor } from './executor-adapter.ts';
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

export interface SessionExecutorBinding {
  readonly append: (event: PendingExecutorEvent) => Promise<void>;
  readonly executorSessionId: string;
  readonly opened: OpenedExecution;
}

export interface ExecutionHost {
  bind(executorId: string, binding: SessionExecutorBinding): () => void;
  dispose(): void;
}

export interface ExecutorHostOptions {
  readonly registry: ExecutorRegistry;
  readonly factories: readonly LegacyExecutorFactory[];
  readonly rules: readonly ExecutionKindRule[];
  readonly instrumentIdOf?: (venue: string, symbol: string) => string;
  readonly onUnsupported?: (factoryId: string, reason: 'unsupported-mode' | 'unknown-kind') => void;
  readonly now?: () => number;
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

function validateRules(rules: readonly ExecutionKindRule[]): void {
  const seen = new Set<string>();
  for (const rule of rules) {
    const key = `${rule.pluginId}|${rule.marketType ?? '*'}`;
    if (seen.has(key)) throw new Error(`duplicate-kind-rule: ${key}`);
    seen.add(key);
  }
}

export function registerExecutionFactories(options: ExecutorHostOptions): ExecutionHost {
  validateRules(options.rules);
  const bindings = new Map<string, SessionExecutorBinding>();
  const disposers: Array<() => void> = [];
  const groups = new Map<string, { pluginId: string; kind: string }>();
  for (const factory of options.factories) {
    const mode = factory.mode ?? factory.id.split(':')[0];
    if (mode === 'testnet' || factory.id.split(':')[0] === 'testnet' || (mode !== 'paper' && mode !== 'live')) {
      options.onUnsupported?.(factory.id, 'unsupported-mode');
      continue;
    }
    const kind = kindOfExecution(factory, options.rules);
    if (kind === undefined) {
      options.onUnsupported?.(factory.id, 'unknown-kind');
      continue;
    }
    const pluginId = pluginOf(factory);
    groups.set(`${pluginId}/${kind}`, { pluginId, kind });
  }
  for (const { pluginId, kind } of groups.values()) {
    const coreFactory: CoreExecutorFactory = {
      kind,
      create: (config) => {
        const binding = bindings.get(config.executorId);
        if (binding === undefined) throw new Error(`unbound-executor: ${config.executorId} is not bound to a session writer`);
        const legacyId = binding.opened.trading.id;
        const bindingMode = legacyId.split(':')[0];
        const bindingPlugin = legacyId.split(':')[1] ?? '';
        const bindingKind = kindOfExecution({ id: legacyId, venue: bindingPlugin } as LegacyExecutorFactory, options.rules);
        if (bindingMode !== config.mode || bindingPlugin !== pluginId || bindingKind !== kind) {
          throw new Error(`bad-factory: ${config.executorId} opened ${legacyId} for ${pluginId}/${kind}`);
        }
        return adaptTradingExecutor({
          executorId: config.executorId,
          executorSessionId: binding.executorSessionId,
          pluginId,
          kind,
          mode: config.mode,
          account: config.account,
          tradingAccount: binding.opened.tradingAccount,
          trading: binding.opened.trading,
          append: binding.append,
          ...(config.restore === undefined ? {} : { restore: config.restore }),
          ...(options.instrumentIdOf === undefined ? {} : { instrumentIdOf: (symbol) => options.instrumentIdOf!(pluginId, symbol) }),
          ...(options.now === undefined ? {} : { now: options.now }),
        });
      },
    };
    disposers.push(options.registry.register({ pluginId, kind, factory: coreFactory }));
  }
  let disposed = false;
  return {
    bind(executorId, binding) {
      if (bindings.has(executorId)) throw new Error(`duplicate-binding: ${executorId}`);
      bindings.set(executorId, binding);
      let unbound = false;
      return () => {
        if (unbound) return;
        unbound = true;
        if (bindings.get(executorId) === binding) bindings.delete(executorId);
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const dispose of disposers.splice(0)) dispose();
      bindings.clear();
    },
  };
}
