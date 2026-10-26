/**
 * `ctx.investBacktestEngines` 的注册表。
 *
 * 与 `investIndicatorEngines` 的纪律相同:同 id 注册抛错、disposer 身份检查、订阅者隔离。
 * 额外提供 `find(sources)`:UI 和宿主都需要同一个「哪个引擎覆盖这组数据源」答案。
 *
 * @module dsh-invest/host/backtest/engines
 */

import { engineCovers, type BacktestBar, type BacktestCostInput, type BacktestEngine, type BacktestEngineInfo, type BacktestRunInput, type BacktestRunResult } from '../../shared/backtest/engines.ts';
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
    async estimate(input: BacktestCostInput) {
      if (!engineCovers(this.info, input.sources)) throw new Error('builtin:simple does not cover these sources');
      return { feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: Date.now() };
    },
    async run(input: BacktestRunInput): Promise<BacktestRunResult> {
      const info = this.info;
      if (!engineCovers(info, input.sources)) throw new Error('builtin:simple does not cover these sources');
      if (!Number.isFinite(input.initialCash) || input.initialCash <= 0) throw new Error('initialCash must be positive');
      const bars = input.bars.filter(validBar);
      if (bars.length < 2) throw new Error('at least two bars are required');
      const cost = await this.estimate(input);
      const feeRate = cost.feeBps / 10_000;
      const slip = cost.slippageBps / 10_000;
      const first = bars[0] as BacktestBar;
      const last = bars.at(-1) as BacktestBar;
      const buyPrice = first.open * (1 + slip);
      const qty = input.initialCash / (buyPrice * (1 + feeRate));
      const buyFee = qty * buyPrice * feeRate;
      const sellPrice = last.close * (1 - slip);
      const sellFee = qty * sellPrice * feeRate;
      const finalEquity = qty * sellPrice - sellFee;
      const pnl = finalEquity - input.initialCash;
      let peak = input.initialCash;
      let maxDrawdownPct = 0;
      for (const bar of bars) {
        const equity = qty * bar.close;
        peak = Math.max(peak, equity);
        maxDrawdownPct = Math.max(maxDrawdownPct, peak <= 0 ? 0 : (peak - equity) / peak * 100);
      }
      return {
        engineId: info.id,
        initialCash: input.initialCash,
        finalEquity,
        pnl,
        pnlPct: pnl / input.initialCash * 100,
        maxDrawdownPct,
        trades: [
          { side: 'buy', time: first.time, price: buyPrice, qty, fee: buyFee },
          { side: 'sell', time: last.time, price: sellPrice, qty, fee: sellFee },
        ],
        cost,
      };
    },
  };
}

function validBar(bar: BacktestBar): boolean {
  return Number.isFinite(bar.time) && Number.isFinite(bar.open) && Number.isFinite(bar.high)
    && Number.isFinite(bar.low) && Number.isFinite(bar.close) && bar.open > 0 && bar.close > 0;
}
