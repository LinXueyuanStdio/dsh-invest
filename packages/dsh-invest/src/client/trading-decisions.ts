/**
 * 决策流需要的成交聚合与基本统计。
 *
 * 这里只读 journal 记录,不从网络或账户状态推导:一笔订单的「成交了多少 / 均价 /
 * 手续费 / 这笔决策赚了多少」必须能从 `transaction.csv` 折回的成交重放出来,否则页面刷新
 * 之后同一个决策会显示两套数字。
 *
 * PnL 用**逐笔成交 + FIFO 持仓**重放:
 *  · 开仓成交记成一个 lot,归属它的 `clientOrderId`;
 *  · 平仓成交按 FIFO 吃掉对手方的 lot,把已实现盈亏记回**开仓那一笔**;
 *  · 平仓决策自己也带一份「本单已实现盈亏」,免得人只看到开仓帖的数字。
 * 这样「开单决策收益」在仓位还没平掉时是浮动的,平掉之后变成已实现,不需要另写
 * 一套账本。
 *
 * 窗口不是全量 journal:调用方只读最近 N 条时,重放从窗口第一笔开始。跨窗口的
 * 开仓/平仓无法配对时,该笔只按「开仓」处理 —— 不伪造一个不存在的历史成本。
 *
 * @module dsh-invest/client/trading-decisions
 */

/** 一笔订单在决策里的角色。 */
export type FillRole = 'open' | 'close' | 'mixed';

/** 盈亏的三种口径。 */
export type FillPnlKind = 'realized' | 'unrealized' | 'mixed';

/** 一笔订单的成交聚合。 */
export interface FillSummary {
  /** 委托数量;没有 intent 时等于已成交数量。 */
  readonly orderQty: number;
  readonly filledQty: number;
  /** 0–100;`orderQty` 缺失时按 100(已成交部分就是全部已知数量)。 */
  readonly fillPct: number;
  readonly count: number;
  /** 成交均价;没有成交时 undefined。 */
  readonly avgPrice?: number;
  /** 手续费合计;任何一笔读不到都是 undefined,不把「不知道」画成 0。 */
  readonly fee?: number;
  readonly role?: FillRole;
  /** 这笔决策的盈亏(开仓的浮动/已实现,或平仓时本单实现的)。 */
  readonly pnl?: number;
  readonly pnlKind?: FillPnlKind;
}

/** 重放时的持仓批次。 */
interface Lot {
  readonly groupId: string;
  readonly side: 'buy' | 'sell';
  readonly price: number;
  qty: number;
}

/** 一笔订单的累计状态。 */
interface GroupState {
  orderQty: number;
  side?: 'buy' | 'sell';
  instrument?: string;
  filledQty: number;
  notional: number;
  fee: number;
  hasFee: boolean;
  count: number;
  opens: boolean;
  closes: boolean;
  /** 本组开出的 lot 之后被平掉时,记回的已实现盈亏。 */
  realized: number;
  /** 本组的平仓成交实现的盈亏。 */
  closedPnl: number;
}

/** 普通对象收窄。 */
function objectOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 有限数字才算有值。 */
function finiteOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 非空字符串。 */
function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** 方向收窄。 */
function sideOf(value: unknown): 'buy' | 'sell' | undefined {
  return value === 'buy' || value === 'sell' ? value : undefined;
}

/**
 * 把一组 journal 记录聚合成「每个 clientOrderId 的成交摘要」。
 * @param records - `transactions` journal(按追加顺序,窗口内的部分即可)。
 * @param marks - 标的 → 当前标记价;缺失时退回该标的最后一笔成交价。
 * @returns clientOrderId → 摘要;没有 intent 也没有成交的 id 不会出现。
 */
export function fillSummariesOf(
  records: readonly Record<string, unknown>[],
  marks: ReadonlyMap<string, number> = new Map(),
): Map<string, FillSummary> {
  const groups = new Map<string, GroupState>();
  const books = new Map<string, Lot[]>();
  const lastPrice = new Map<string, number>();

  const groupOf = (id: string): GroupState => {
    let group = groups.get(id);
    if (group === undefined) {
      group = { orderQty: 0, filledQty: 0, notional: 0, fee: 0, hasFee: false, count: 0, opens: false, closes: false, realized: 0, closedPnl: 0 };
      groups.set(id, group);
    }
    return group;
  };

  for (const record of records) {
    const type = record['type'];

    if (type === 'intent') {
      const intent = objectOf(record['intent']);
      const id = textOf(intent?.['clientOrderId']) ?? textOf(record['clientOrderId']);
      if (id === undefined) continue;
      const group = groupOf(id);
      const qty = finiteOf(intent?.['qty']);
      if (qty !== undefined && qty > 0) group.orderQty = qty;
      const side = sideOf(intent?.['side']);
      if (side !== undefined) group.side = side;
      const instrument = textOf(intent?.['instrumentId']);
      if (instrument !== undefined) group.instrument = instrument;
      continue;
    }

    if (type !== 'fill') continue;
    const fill = objectOf(record['fill']);
    const id = textOf(fill?.['clientOrderId']) ?? textOf(record['clientOrderId']);
    const qty = finiteOf(fill?.['qty']);
    const price = finiteOf(fill?.['price']);
    if (id === undefined || qty === undefined || qty <= 0 || price === undefined || price <= 0) continue;
    const group = groupOf(id);
    const side = sideOf(fill?.['side']) ?? group.side;
    const instrument = textOf(fill?.['instrumentId']) ?? group.instrument;
    if (side === undefined || instrument === undefined) continue;
    group.side = side;
    group.instrument = instrument;
    if (group.orderQty <= 0) group.orderQty = qty;
    group.filledQty += qty;
    group.notional += qty * price;
    group.count += 1;
    lastPrice.set(instrument, price);
    const fee = finiteOf(fill?.['feeNotional']);
    if (fee !== undefined && fee >= 0) {
      group.fee += fee;
      group.hasFee = true;
    }

    /*
     * 先配对手方 lot(平仓),剩下的才开新 lot。一个 overshoot 的成交可以同时
     * 平掉旧仓并反向开仓,所以两段都要走,不能二选一。
     */
    const book = books.get(instrument) ?? [];
    let remaining = qty;
    if (book.length > 0 && book[0]!.side !== side) {
      group.closes = true;
      while (remaining > 0 && book.length > 0 && book[0]!.side !== side) {
        const lot = book[0]!;
        const take = Math.min(lot.qty, remaining);
        const pnl = (price - lot.price) * take * (lot.side === 'buy' ? 1 : -1);
        // 已实现盈亏记回**开仓那一笔**:决策的收益才会跟着持仓走到平仓。
        groupOf(lot.groupId).realized += pnl;
        group.closedPnl += pnl;
        lot.qty -= take;
        remaining -= take;
        if (lot.qty <= 0.0000000001) book.shift();
      }
    }
    if (remaining > 0) {
      book.push({ groupId: id, side, price, qty: remaining });
      group.opens = true;
    }
    books.set(instrument, book);
  }

  const result = new Map<string, FillSummary>();
  for (const [id, group] of groups) {
    const avgPrice = group.filledQty > 0 ? group.notional / group.filledQty : undefined;
    const fillPct = group.orderQty > 0
      ? Math.max(0, Math.min(100, (group.filledQty / group.orderQty) * 100))
      : group.filledQty > 0 ? 100 : 0;
    let unrealized = 0;
    if (group.instrument !== undefined) {
      const mark = marks.get(group.instrument) ?? lastPrice.get(group.instrument);
      if (mark !== undefined && Number.isFinite(mark)) {
        for (const lot of books.get(group.instrument) ?? []) {
          if (lot.groupId !== id) continue;
          unrealized += (mark - lot.price) * lot.qty * (lot.side === 'buy' ? 1 : -1);
        }
      }
    }
    const realized = group.realized + group.closedPnl;
    const pnl = group.count > 0 ? realized + unrealized : undefined;
    const pnlKind: FillPnlKind | undefined = pnl === undefined
      ? undefined
      : realized !== 0 && unrealized !== 0 ? 'mixed' : unrealized !== 0 ? 'unrealized' : 'realized';
    const role: FillRole | undefined = group.opens && group.closes
      ? 'mixed'
      : group.opens ? 'open' : group.closes ? 'close' : undefined;
    result.set(id, {
      orderQty: group.orderQty,
      filledQty: group.filledQty,
      fillPct,
      count: group.count,
      ...(avgPrice === undefined ? {} : { avgPrice }),
      ...(group.hasFee ? { fee: group.fee } : {}),
      ...(role === undefined ? {} : { role }),
      ...(pnl === undefined ? {} : { pnl }),
      ...(pnlKind === undefined ? {} : { pnlKind }),
    });
  }
  return result;
}
