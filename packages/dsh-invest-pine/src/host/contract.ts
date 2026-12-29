import type { ContractReplay, ScriptBar } from 'dsh-invest';
import type { Context } from 'pinets';

/** PineTS 负责排单和成交。每次脚本执行前，先把本根开盘成交交给交易所账本。 */
export function contractSession(replay: ContractReplay, bars: readonly ScriptBar[]) {
  let account: ReturnType<ContractReplay['start']> | undefined;
  let closed = 0;
  const totals = { wintrades: 0, losstrades: 0, eventrades: 0, grossprofit: 0, grossloss: 0 };
  let halted: Context | undefined;
  const stop = new Error('maintenance-margin');
  function accountBar(ctx: Context) {
    const state = ctx.strategy;
    if (!state) throw new Error('合约回测需要策略状态');
    const config = state.config;
    if (!account) {
      if (config.calc_on_order_fills || config.process_orders_on_close || config.default_qty_type !== 'fixed') {
        throw new Error('合约全仓回测需要固定数量和下一根开盘成交');
      }
      if (config.commission_value) throw new Error('请只在合约全仓设置中指定手续费');
      // 禁用线性保证金和线性佣金。保留 Pine 的原生订单队列、滑点、反手和成交价格。
      config.margin_long = config.margin_short = 0;
      state.account_currency = replay.currency;
      account = replay.start(state.initial_capital);
      ctx.pine.strategy.margin_liquidation_price = () => account?.result.contract.last?.liquidationPrice ?? NaN;
    }
    const index = account.result.equity.length;
    if (ctx.idx !== index || !bars[index]) throw new Error('合约回测需要逐根顺序执行');
    const fills = [];
    const exits = state.closedtrades.slice(closed);
    for (const row of exits) {
      if (row.entry_bar_index === index || row.exit_bar_index !== index || row.exit_price === undefined) {
        throw new Error('不能确定合约成交时序');
      }
      fills.push({ quantity: -row.size, price: row.exit_price });
    }
    for (const row of state.opentrades) {
      if (row.entry_bar_index === index) fills.push({ quantity: row.size, price: row.entry_price });
    }
    const point = account.advance(bars[index].time, fills);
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
      const initialized = !!ctx.strategy;
      if (initialized) accountBar(ctx);
      const result = await call();
      if (!initialized) accountBar(ctx);
      if (ctx.strategy?.pending_orders.some(order => order.status === 'pending'
        && (order.type !== 'market' || order.immediately))) {
        throw new Error('合约回测只支持下一根开盘成交的市价单');
      }
      return result;
    },
    stopped(error: unknown) { return error === stop ? halted : undefined; },
    result() {
      if (!account) throw new Error('没有合约结算账本');
      return account.result;
    },
  };
}
