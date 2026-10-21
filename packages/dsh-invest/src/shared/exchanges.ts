/**
 * 交易所适配器的**可过 wire 的形状**。
 *
 * `ctx.investExchanges` 的完整适配器带 `probe()` / `cards()` / `venue()`,那些函数
 * 只活在 host 进程里。设置页需要的是同一份目录的**投影**:交易所 id、模式、凭据字段、
 * 能力目录。两边共用这里的一份类型,避免「插件注册的字段名」与「界面渲染的字段名」
 * 各写一遍然后漂移。
 *
 * @module dsh-invest/shared/exchanges
 */

/** 交易所支持的凭据字段(不同交易所的字段名可以不同)。 */
export interface ExchangeCredentialField {
  readonly key: string;
  readonly label: string;
  readonly secret?: boolean;
  readonly required?: boolean;
  readonly placeholder?: string;
}

/** 一项能力在目录里的静态描述。 */
export interface ExchangeCapabilityDescriptor {
  /** 稳定 id;连接卡里保存的结果按它对齐。 */
  readonly id: string;
  /** 展示名。核心交易所用字典翻译;插件交易所直接用这里的字符串。 */
  readonly label: string;
  /**
   * 数据能力还是账户能力。
   *
   * 数据能力决定数据源卡,账户能力决定账户卡;这也让「只看行情的 Key」可以在
   * 没有账户能力时仍然合法。
   */
  readonly kind: 'data' | 'account';
  /** 稳定市场标识,用于账户卡/数据源卡 id 后缀。 */
  readonly market: string;
}

/** 一个交易所的可过 wire 描述。 */
export interface ExchangeDescriptor {
  readonly id: string;
  readonly label: string;
  readonly modes: readonly ('live' | 'testnet')[];
  /** 这个交易所会创建哪些执行器;交易账户页据此隐藏「手工连接」。 */
  readonly executorIds: readonly string[];
  readonly credentialFields: readonly ExchangeCredentialField[];
  readonly capabilities: readonly ExchangeCapabilityDescriptor[];
}

/**
 * 派生数据源的符号写法提示。
 *
 * `binance` 表示「把 BTC/USD 折成 BTCUSDT」;`keep` 表示 adapter 自己认当前 ticker。
 * 浏览器只知道 source 设置,不知道 adapter 的函数,所以这条提示必须落在设置里。
 */
export type ExchangeSymbolHint = 'binance' | 'keep';

/**
 * 把适配器的市场 id 折成界面字典的两档;不认识的原样显示。
 * @param market - 适配器市场 id。
 * @returns `spot` / `perp`,或 undefined。
 */
export function exchangeMarketKind(market: string): 'spot' | 'perp' | undefined {
  if (market === 'spot') return 'spot';
  if (market === 'perp' || market === 'futures' || market === 'future') return 'perp';
  return undefined;
}
