/**
 * 资产页对下游插件的**纯类型**契约入口:`import type { ... } from 'dsh-invest-asset/client/service'`。
 *
 * 与核心的 `dsh-invest/client/service` 同一条纪律:这里**不许**出现任何值导出。
 * 自选页只读持仓，不画资产页的组合账目，所以契约只给 `read()` 与持仓行。
 *
 * @module dsh-invest-asset/client/service
 */

/** 组合切片维度。 */
export type InvestAssetScope =
  | { readonly kind: 'account'; readonly accountId: string }
  | { readonly kind: 'strategy'; readonly strategyId: string };

/** 一行持仓（字段与核心 `/trading/portfolios` 的 wire 一致）。 */
export interface InvestAssetPosition {
  readonly instrumentId: string;
  /** 有符号：负数是空头。 */
  readonly qty: number;
  readonly avgPrice: number;
  readonly markPrice: number;
  readonly notional: number;
  readonly unrealizedPnl: number;
  readonly weight: number;
}

/** 一个组合切片的持仓。 */
export interface InvestAssetPortfolio {
  readonly id: string;
  readonly label: string;
  readonly scope: InvestAssetScope;
  readonly asOf: number;
  readonly positions: readonly InvestAssetPosition[];
}

/** 读不到的一个切片（核心的 `failures[]`）。 */
export interface InvestAssetFailure {
  readonly id: string;
  readonly message: string;
}

/** 一次成功读取。 */
export interface InvestAssetSnapshot {
  readonly portfolios: readonly InvestAssetPortfolio[];
  readonly failures: readonly InvestAssetFailure[];
}

/** 一次读取的结论。 */
export type InvestAssetReadResult =
  | ({ readonly ok: true } & InvestAssetSnapshot)
  | {
    readonly ok: false;
    readonly code: string;
    readonly message: string;
    readonly retryable: boolean;
  };

/** 读取时由调用方带上的会话/工作区（宿主用它解析工作区）。 */
export interface InvestAssetReadOptions {
  readonly sessionId?: string;
  readonly workspace?: string;
}

/** `ctx.investAsset`：资产包暴露给其它插件的只读面。 */
export interface InvestAssetService {
  read(options?: InvestAssetReadOptions): Promise<InvestAssetReadResult>;
}
