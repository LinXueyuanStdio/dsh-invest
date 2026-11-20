/**
 * 本包对宿主（DSH + 核心）的结构重述。
 *
 * 全部是类型：运行期不 import 核心，避免第二份注册表。形状证不过就返回
 * `undefined`，由调用方降级，而不是抛错把整页拖下去。
 *
 * @module dsh-invest-market/client/types
 */

import type {
  InstrumentDetailFace,
  InvestDataApi,
  InvestNavEntry,
  InvestPagesApi,
} from 'dsh-invest/client/service';

/** 语言快照。 */
export interface LocaleSnapshot {
  active: string;
  revision?: number;
}

/** 语言服务面（与核心/宿主同形的最小集）。 */
export interface LocaleFace {
  register(namespace: string, dicts: Record<string, Record<string, string>>): () => void;
  bind(namespace: string): (key: string, params?: Record<string, string | number>) => string;
  getSnapshot(): LocaleSnapshot;
  subscribe(listener: () => void): () => void;
}

/** `ctx.invest.nav`（只用到注册）。 */
export interface MarketNav {
  register(entry: InvestNavEntry): () => void;
}

/** `ctx.invest`（只声明本页用到的面）。 */
export interface MarketInvestService {
  readonly features: readonly string[];
  readonly data: InvestDataApi;
  readonly nav: MarketNav;
  /** 标的详情面；旧宿主可能没有，缺了只让卡片不可点/没有成分股 tab。 */
  readonly instrumentDetail?: InstrumentDetailFace;
  /** 核心的页面栈（D-18）；旧宿主可能没有，缺了详情退回窗口级浮层。 */
  readonly pages?: InvestPagesApi;
}

/** 浏览器半的 ctx 最小切面。 */
export interface ClientCtx {
  effect(fn: () => (() => void) | void, label?: string): unknown;
  inject?(
    deps: readonly string[],
    fn: (injected: { get(name: string): unknown }) => (() => void) | void,
  ): { dispose?: () => void } | void;
  /** cordis 内建日志服务；缺席时静默（本包不写 console）。 */
  logger?: unknown;
}
