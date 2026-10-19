/**
 * `ctx.investBacktestEngines` 的注册表。
 *
 * 与 `investEngines` 的纪律相同:同 id 注册抛错、disposer 身份检查、订阅者隔离。
 * 额外提供 `find(sources)`:UI 和宿主都需要同一个「哪个引擎覆盖这组数据源」答案。
 *
 * @module dsh-invest/host/backtest/engines
 */

import { engineCovers, type BacktestEngine, type BacktestEngineInfo } from '../../shared/backtest/engines.ts';
import { createRegistry, type Registry } from '../../shared/registry.ts';

/** 回测引擎注册表。 */
export interface BacktestEngineRegistry {
  register(engine: BacktestEngine): () => void;
  get(id: string): BacktestEngine | undefined;
  list(): readonly BacktestEngineInfo[];
  find(sources: readonly string[]): BacktestEngine | undefined;
  subscribe(listener: () => void): () => void;
}

/** 造注册表。 */
export function createBacktestEngineRegistry(warn: (message: string) => void = () => {}): BacktestEngineRegistry {
  const registry: Registry<{ id: string; engine: BacktestEngine }> = createRegistry('回测引擎', warn);
  return {
    register(engine) {
      return registry.register({ id: engine.info.id, engine });
    },
    get(id) {
      return registry.get(id)?.engine;
    },
    list() {
      return registry.list().map(({ engine }) => engine.info);
    },
    find(sources) {
      return registry.list().map(({ engine }) => engine).find((engine) => engineCovers(engine.info, sources));
    },
    subscribe: registry.subscribe,
  };
}

/** 内置的最简现货引擎:只声明它真正会算的两项成本。 */
export function createBuiltinBacktestEngine(): BacktestEngine {
  return {
    info: {
      id: 'builtin:simple',
      label: 'Built-in spot',
      sources: ['BINANCE', 'BINANCE_TESTNET'],
      assetClasses: ['spot'],
      capabilities: { fees: true, slippage: true, funding: false },
    },
    async estimate(input) {
      if (!engineCovers(this.info, input.sources)) throw new Error('builtin:simple does not cover these sources');
      return { feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: Date.now() };
    },
  };
}
