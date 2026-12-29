import type { ContractReplay, ScriptMarket } from 'dsh-invest';
import { contractTape } from './contract-tape.ts';
import { matchTrades } from './contract-broker.ts';
import type { Context, Kline } from 'pinets';

/** 主 Context 每根 K 线只求值一次，挂单由真实成交序列推进。 */
export function contractSession(runtime: typeof import('pinets'), replay: ContractReplay, market: ScriptMarket, bars: readonly Kline[]) {
  const tape = contractTape(market, bars);
  let queue: NonNullable<Context['strategy']>['pending_orders'] = [];
  let account: ReturnType<ContractReplay['start']> | undefined;
  let closed = 0;
  const totals = { wintrades: 0, losstrades: 0, eventrades: 0, grossprofit: 0, grossloss: 0 };
  let halted: Context | undefined;
  const stop = new Error('maintenance-margin');
  function initialize(ctx: Context) {
    const state = ctx.strategy;
    if (!state) throw new Error('合约回测需要策略状态');
    const config = state.config;
    if (!account) {
      if (config.calc_on_order_fills || config.default_qty_type !== 'fixed') {
        throw new Error('合约全仓回测需要固定数量且不支持成交后重算');
      }
      if (config.commission_value) throw new Error('请只在合约全仓设置中指定手续费');
      // 禁用线性保证金和线性佣金。保留 Pine 的原生订单队列、滑点、反手和成交价格。
      config.margin_long = config.margin_short = 0;
      state.account_currency = replay.currency;
      account = replay.start(state.initial_capital);
      ctx.pine.strategy.margin_liquidation_price = () => account?.result.contract.last?.liquidationPrice ?? NaN;
    }
  }
  function sync(ctx: Context) {
    const state = ctx.strategy!;
    if (!account) throw new Error('合约账本未初始化');
    const point = account.result.contract.last;
    const exits = state.closedtrades.slice(closed);
    if (account.result.contract.risk) { halted = ctx; throw stop; }
    if (Math.abs(point.quantity - state.position_size) > 1e-8) throw new Error('策略持仓与合约账本不一致');
    for (const row of exits) {
      const profit = account.result.trades[closed++]!.profit;
      row.profit = profit;
      if (profit > 0) { totals.wintrades++; totals.grossprofit += profit; }
      else if (profit < 0) { totals.losstrades++; totals.grossloss -= profit; }
      else totals.eventrades++;
    }
    Object.assign(state, totals, {
      wintrades_total_profit: totals.grossprofit, losstrades_total_loss: totals.grossloss,
    });
    state.position_avg_price = point.quantity ? point.entry : NaN;
    state.netprofit = point.wallet - state.initial_capital;
    state.openprofit = point.unrealized;
    state.equity = point.equity;
  }
  return {
    async run(ctx: Context, call: () => unknown) {
      const index = account?.result.equity.length ?? 0;
      if (ctx.idx !== index || !bars[index]) throw new Error('合约回测需要逐根顺序执行');
      const next = await tape.next();
      if (next.done) throw new Error('逐笔区间提前结束');
      const time = bars[index].openTime;
      // 第一根在 strategy() 声明后取得账户参数。后续根在脚本读取持仓前完成逐笔结算。
      if (account) {
        ctx.strategy!.pending_orders = queue;
        account.advance(time, await matchTrades(runtime, replay, ctx, next.value, false,
          ctx.strategy!.config.process_orders_on_close ? undefined : bars[index - 1]?.close));
        sync(ctx);
      }
      const result = await call();
      if (!account) {
        initialize(ctx);
        account!.advance(time, []);
        sync(ctx);
      }
      const state = ctx.strategy!;
      const closeOrders = state.pending_orders.some(o => o.bar === index && (state.config.process_orders_on_close || o.immediately));
      if (closeOrders) {
        const fills = await matchTrades(runtime, replay, ctx, next.value, true, bars[index]!.close);
        if (fills.length) {
          account!.atClose(time, fills);
          sync(ctx);
        }
      }
      // 避免主图 OHLC 模拟器重复撮合，下一根求值前再接回 PineTS 订单。
      queue = state.pending_orders;
      state.pending_orders = [];
      return result;
    },
    dispose: () => tape.return(undefined),
    stopped(error: unknown) { return error === stop ? halted : undefined; },
    result() {
      if (!account) throw new Error('没有合约结算账本');
      return account.result;
    },
  };
}
