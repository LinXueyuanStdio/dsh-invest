/**
 * 执行器注册表。
 *
 * 核心只内置 paper；testnet/live 由插件注册。这张表是「谁能真正 place」的唯一
 * 入口 —— Run 的账户 `executorId` 决定它用哪一个，缺失时启动 Run 直接失败，
 * 不会静默退回 paper。
 *
 * @module dsh-invest/host/trading/executors
 */

import type { AccountState, CredentialField, ExecutionMode, FundingView, OrderIntent, OrderStatusView, OrderType, HoldingView, RestingOrder, TradingAccount } from '../../shared/trading/index.ts';

/** 执行器最小面。 */
export interface TradingExecutor {
  readonly id: string;
  /** 这个执行器支持哪些执行模式；一个 live 账户不能落到 paper 执行器上。 */
  readonly modes: readonly ExecutionMode[];
  /** 这个执行器支持的订单类型；缺省只有 limit，旧插件不受影响。 */
  readonly orderTypes?: readonly OrderType[];
  /** 账户页按提供商协议渲染的凭据字段；不声明表示不需要密钥。 */
  readonly credentialFields?: readonly CredentialField[];
  /** 这个执行器是现货还是衍生品；界面据此决定要不要显示杠杆/保证金字段。 */
  readonly market?: 'spot' | 'perp';
  /**
   * 可选：读某个标的的资金费率/标记价。衍生品才有；没有它界面就不画这一行。
   */
  funding?(account: TradingAccount, instrumentId: string, credentials?: Readonly<Record<string, string>>): Promise<FundingView>;
  /**
   * 提交订单。
   *
   * 返回 {@link RestingOrder} 表示「已受理但没完全成交」，其余返回值按成交处理
   * （旧插件只实现后者）。未成交不再是异常 —— 挂单是实盘的正常状态。
   */
  place(intent: OrderIntent, account: TradingAccount, credentials?: Readonly<Record<string, string>>): Promise<unknown>;
  /**
   * 可选：查一张挂单现在怎么样了。
   *
   * 没有这个方法的执行器只会产生「立即成交或失败」，与加挂单之前完全一样。
   * 成交量/成交额都是**累计**值，同步侧只写差额。
   */
  orderStatus?(account: TradingAccount, order: RestingOrder, credentials?: Readonly<Record<string, string>>): Promise<OrderStatusView>;
  /**
   * 可选：真实账户的现金与持仓；testnet/live 插件实现后，账户页与风控使用同一视图。
   *
   * `equity` 是给**衍生品**账户的口子：它们的权益不等于 `cash + Σ notional`（仓位是
   * 敞口，不是买下的资产）。缺省时运行时按现货口径 `cash + Σ notional` 汇总。
   */
  snapshot?(account: TradingAccount, credentials?: Readonly<Record<string, string>>): Promise<{ cash: number; positions: readonly HoldingView[]; equity?: number }>;
  /** 可选：真实账户的未成交订单。 */
  openOrders?(account: TradingAccount, credentials?: Readonly<Record<string, string>>): Promise<readonly unknown[]>;
  /** 可选：撤单；paper 立即成交，没有可撤订单。 */
  cancel?(account: TradingAccount, clientOrderId: string, credentials?: Readonly<Record<string, string>>): Promise<boolean>;
  /** 可选：启动/恢复前与交易所对账；paper 无外部状态，默认一致。 */
  reconcile?(account: TradingAccount, credentials?: Readonly<Record<string, string>>): Promise<{ ok: boolean; message?: string }>;
  /** 可选：人类点「测试」时探测连接；不实现则视为不支持测试。 */
  probe?(account: TradingAccount, credentials?: Readonly<Record<string, string>>): Promise<{ state: AccountState; message?: string }>;
}

/** 注册表。 */
export interface ExecutorRegistry {
  register(executor: TradingExecutor): () => void;
  get(id: string): TradingExecutor | undefined;
  list(): readonly TradingExecutor[];
}

/** 构造参数。 */
export interface ExecutorRegistryOptions {
  /**
   * 后备表:本表没有的 id 从这里找。
   *
   * 按工作区建的那张表用它挂到全局插件表上:核心执行器是**每工作区一份**(它们
   * 要按该工作区的代理设置出站),而插件执行器仍然只有一份。`list` 会合并两张
   * 表并按 id 去重(本表先到先得)。
   */
  readonly fallback?: ExecutorRegistry;
}

/**
 * 造一个执行器注册表。
 * @param options - 后备表(可选)。
 * @returns 空表。
 */
export function createExecutorRegistry(options: ExecutorRegistryOptions = {}): ExecutorRegistry {
  const entries = new Map<string, TradingExecutor>();
  const fallback = options.fallback;
  return {
    register(executor) {
      if (executor.id.trim() === '') throw new Error('executor id is required');
      if (entries.has(executor.id)) throw new Error(`duplicate executor: ${executor.id}`);
      entries.set(executor.id, executor);
      return () => {
        if (entries.get(executor.id) === executor) entries.delete(executor.id);
      };
    },
    get: (id) => entries.get(id) ?? fallback?.get(id),
    list: () => {
      const merged = new Map<string, TradingExecutor>();
      for (const executor of entries.values()) merged.set(executor.id, executor);
      for (const executor of fallback?.list() ?? []) {
        if (!merged.has(executor.id)) merged.set(executor.id, executor);
      }
      return [...merged.values()];
    },
  };
}
