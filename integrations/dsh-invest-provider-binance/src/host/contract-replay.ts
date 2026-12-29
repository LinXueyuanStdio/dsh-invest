import type { ContractReplay, MarginConfig, MarginPoint, ContractReport } from 'dsh-invest';
import { contractOrders } from './contract-orders.ts';

type Fill = Parameters<ReturnType<ContractReplay['start']>['advance']>[1][number];

export interface ContractRules {
  symbol: string;
  currency: string;
  inverse: boolean;
  face: number;
  tick: number;
  lot: number;
  minQty: number;
  maxQty: number;
  minNotional: number;
  limitLot?: { lot: number; minQty: number; maxQty: number };
}

export interface MarkMinute {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  funding?: { rate: number; mark: number; time: number };
}

export function invalid(message: string): never {
  throw Object.assign(new Error(message), { code: 'bad-args' });
}

export function marginConfig(raw: unknown): MarginConfig {
  const cfg = raw as MarginConfig;
  if (!cfg || !Number.isInteger(cfg.leverage) || cfg.leverage < 1 || !Number.isFinite(cfg.takerBps)
    || !Number.isFinite(cfg.makerBps) || cfg.makerBps < 0 || cfg.makerBps >= 10000
    || cfg.takerBps < 0 || cfg.takerBps >= 10000 || !Array.isArray(cfg.tiers) || !cfg.tiers.length) {
    invalid('合约回测需要明确指定全仓杠杆、成交费率和维持保证金档位');
  }
  let cap = 0, rate = 0, maximum = Infinity;
  for (const tier of cfg.tiers) {
    if (!tier || !Number.isFinite(tier.cap) || tier.cap <= cap || !Number.isFinite(tier.maintenanceBps)
      || tier.maintenanceBps <= 0 || tier.maintenanceBps < rate || tier.maintenanceBps >= 10000
      || !Number.isInteger(tier.maxLeverage) || tier.maxLeverage < 1 || tier.maxLeverage > maximum) {
      invalid('无效的保证金档位，请按结算币名义价值上限递增填写');
    }
    cap = tier.cap;
    rate = tier.maintenanceBps;
    maximum = tier.maxLeverage;
  }
  if (cfg.leverage > cfg.tiers[0]!.maxLeverage) invalid('杠杆超过首档上限');
  return { leverage: cfg.leverage, makerBps: cfg.makerBps, takerBps: cfg.takerBps,
    tiers: cfg.tiers.map(({ cap, maintenanceBps, maxLeverage }) => ({ cap, maintenanceBps, maxLeverage })) };
}

/** 单标的全仓。反向合约 q 为张数，face 为每张美元面值，所有资金字段以基础币计。 */
export function contractReplay(
  rules: ContractRules, config: MarginConfig, minutes: readonly MarkMinute[], step: number,
): ContractReplay {
  const { currency, inverse, face, symbol, tick } = rules;
  const value = (q: number, price: number) => inverse ? q * face / price : q * price;
  const pnl = (q: number, entry: number, price: number) => inverse
    ? q * face * (1 / entry - 1 / price) : q * (price - entry);
  let previous = 0, rate = 0, deduction = 0;
  const tiers = config.tiers.map(tier => {
    const floor = previous;
    const next = tier.maintenanceBps / 10000;
    deduction += floor * (next - rate);
    previous = tier.cap;
    rate = next;
    return { ...tier, floor, rate, deduction };
  });
  return { currency, tick, match: contractOrders(rules), start(capital) {
    if (!Number.isFinite(capital) || capital <= 0) invalid('初始保证金必须大于零');
    let wallet = capital, quantity = 0, entry = 0, entryTime = 0, cost = 0, cursor = 0;
    const contract: ContractReport = {
      model: inverse ? 'inverse' : 'linear', symbol, currency, contractSize: face, config,
      parameterSource: 'user', markSource: 'Binance markPriceKlines 1m', events: [],
      specSource: 'Binance exchangeInfo', fundingSource: 'Binance fundingRate',
      limits: { tick, lot: rules.lot, minQty: rules.minQty, maxQty: rules.maxQty, minNotional: rules.minNotional, limitLot: rules.limitLot },
      fees: 0, funding: 0, realized: 0, peakInitial: 0, peakMaintenance: 0,
      last: point(minutes[0]!.time, minutes[0]!.open),
    };
    const result: ReturnType<ContractReplay['start']>['result'] = {
      initialCapital: capital, trades: [], equity: [], contract,
    };

    // 强平价可能落入另一档。逐档求解 equity = maintenance 并验证候选价所在档。
    function liquidationPrice() {
      for (const t of tiers) {
        const price = inverse
          ? face * (quantity + Math.abs(quantity) * t.rate) / (wallet + quantity * face / entry + t.deduction)
          : (quantity * entry - wallet - t.deduction) / (quantity - Math.abs(quantity) * t.rate);
        if (price > 0 && Number.isFinite(price)) {
          const n = Math.abs(value(quantity, price));
          if (n > t.floor && n <= t.cap) return price;
        }
      }
      return undefined;
    }

    function point(time: number, mark: number): MarginPoint {
      const notional = Math.abs(value(quantity, mark));
      const index = tiers.findIndex(t => t.cap >= notional);
      const tier = tiers[index];
      if (!tier) invalid('持仓名义价值超出已配置的保证金档位');
      const initial = notional / config.leverage;
      const maintenance = quantity ? notional * tier.rate - tier.deduction : 0;
      const unrealized = quantity ? pnl(quantity, entry, mark) : 0;
      const equity = wallet + unrealized;
      const liquid = quantity ? liquidationPrice() : undefined;
      return {
        time, mark, quantity, entry, wallet, unrealized, equity, notional, initial, maintenance,
        tier: quantity ? index + 1 : 0, available: Math.max(0, equity - initial),
        ...(liquid === undefined ? {} : { liquidationPrice: liquid }),
      };
    }

    function check(time: number, mark: number, phase: 'open' | 'extreme' | 'funding' | 'close') {
      const state = point(time, mark);
      contract.peakInitial = Math.max(contract.peakInitial, state.initial);
      contract.peakMaintenance = Math.max(contract.peakMaintenance, state.maintenance);
      if (quantity && state.equity <= state.maintenance) {
        contract.risk = { minute: time, phase, reason: 'maintenance-margin' };
        contract.events.push({ ...state, kind: 'risk', amount: 0, price: mark });
        contract.last = state;
        return true;
      }
      return false;
    }

    function fund(at: number, record: NonNullable<MarkMinute['funding']>) {
      if (!quantity) return false;
      const amount = -value(quantity, record.mark) * record.rate;
      wallet += amount;
      contract.funding += amount;
      cost -= amount;
      contract.events.push({ ...point(record.time, record.mark), kind: 'funding', price: record.mark,
        amount, rate: record.rate });
      return check(at, record.mark, 'funding');
    }

    function fill(time: number, mark: number, order: Fill) {
      const { quantity: change, price, execution } = order;
      const size = Math.abs(change);
      const orderSize = execution?.orderQty ?? size;
      const limit = execution && ['limit', 'stop-limit', 'take-profit'].includes(execution.method);
      const lot = limit && rules.limitLot ? rules.limitLot : rules;
      if (!(price > 0) || !Number.isFinite(price + size) || orderSize < lot.minQty || orderSize > lot.maxQty
        || Math.abs(size / lot.lot - Math.round(size / lot.lot)) > 1e-7) {
        invalid('成交数量不符合合约最小量、步长或上限 ' + symbol + ' / ' + lot.lot);
      }
      const closing = quantity * change < 0;
      if (closing && size > Math.abs(quantity) + 1e-10) invalid('反手需要先平仓再开仓');
      const fee = Math.abs(value(change, price)) * (execution?.maker ? config.makerBps : config.takerBps) / 10000;
      const old = Math.abs(quantity);
      if (closing) {
        const gross = pnl(-change, entry, price);
        const allocated = cost * size / old;
        result.trades.push({ entryTime, entryPrice: entry, exitTime: time, exitPrice: price,
          size: -change, profit: gross - fee - allocated });
        cost -= allocated;
        contract.realized += gross;
        wallet += gross;
      } else {
        if (!inverse && orderSize * price < rules.minNotional) invalid('开仓低于最小名义价值');
        if (!quantity) entryTime = time;
        entry = !quantity ? price : inverse
          ? (old + size) / (old / entry + size / price)
          : (old * entry + size * price) / (old + size);
        cost += fee;
      }
      const unit = rules.limitLot?.lot ?? rules.lot;
      quantity = Math.round((quantity + change) / unit) * unit;
      if (!quantity) { entry = 0; cost = 0; }
      wallet -= fee;
      contract.fees += fee;
      const state = point(time, mark);
      if (!closing && (config.leverage > tiers[state.tier - 1]!.maxLeverage || state.equity < state.initial)) {
        invalid('全仓可用保证金不足或杠杆超过当前档位上限 ' + new Date(time).toISOString());
      }
      contract.events.push({ ...state, price, ...(execution ? { execution } : {}), kind: closing ? 'close' : 'open', amount: -fee });
    }

    return { result, atClose(time, fills) {
      const m = minutes[cursor - 1];
      if (!m || m.time + 60000 !== time + step || contract.risk) invalid('收盘撮合时间不一致');
      for (const order of fills) fill(order.time ?? m.time, m.close, order);
      if (!check(m.time, m.close, 'close')) contract.last = point(m.time, m.close);
      result.equity.at(-1)!.value = contract.last.equity;
      return contract.last;
    }, advance(time, fills) {
      let next = 0;
      if (contract.risk || minutes[cursor]?.time !== time) invalid('合约账本与回测时间不一致');
      for (let at = time; at < time + step; at += 60000) {
        const m = minutes[cursor++];
        if (!m || m.time !== at) invalid('标记价格缺少分钟 ' + at);
        if (check(at, m.open, 'open')) break;
        // 同毫秒先结算旧仓。盘中成交按交易 ID 顺序交付，标记价仅有分钟粒度。
        let due = m.funding;
        while (next < fills.length) {
          const order = fills[next]!;
          const stamp = order.time ?? time;
          if (stamp >= at + 60000) break;
          if (stamp < at) invalid('成交时间早于当前分钟');
          if (due && due.time <= stamp) {
            if (fund(at, due)) break;
            due = undefined;
          }
          // 缺少分钟内标记价顺序时，减仓前先检查原仓最不利极值，防止提前离场掩盖风险。
          if (stamp > at && quantity * order.quantity < 0 && check(at, quantity > 0 ? m.low : m.high, 'extreme')) break;
          fill(stamp, m.open, order);
          next++;
          if (check(at, m.open, 'open')) break;
        }
        if (contract.risk || (due && fund(at, due))) break;
        if (quantity) {
          if (check(at, quantity > 0 ? m.low : m.high, 'extreme')) break;
          const other = point(at, quantity > 0 ? m.high : m.low);
          contract.peakInitial = Math.max(contract.peakInitial, other.initial);
          contract.peakMaintenance = Math.max(contract.peakMaintenance, other.maintenance);
        }
        contract.last = point(at, m.close);
      }
      if (!contract.risk && next !== fills.length) invalid('成交时间超出当前周期');
      result.equity.push({ time, value: contract.last.equity });
      return contract.last;
    } };
  } };
}
