/**
 * 宿主半入口:把长桥的四个面注册进 dsh-invest 的微内核。
 *
 * 核心不认识 `700.HK`、`x-api-signature` 或 `stock_info`;它只提供空的注册表。
 * 缺了这个包,图表里没有 `LONGBRIDGE.HOST`,交易账户页没有长桥连接,策略也
 * 找不到 `longbridge` 执行器,标的详情的三个 tab 全是 `not-covered`。
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 *
 * @module dsh-invest-provider-longbridge
 */

import type {
  DetailFacet,
  EgressFetch,
  EgressPort,
  ExecutorScope,
  ExecutionFacet,
  InvestHostCtx,
  TradingAccount,
} from 'dsh-invest';
import { longbridgeDetailProvider } from './host/detail.ts';
import { createLongbridgeExchange, LONGBRIDGE_CREDENTIAL_FIELDS } from './host/exchange.ts';
import { createLongbridgeExecutor } from './host/executor.ts';
import type { LongbridgeFetch } from './host/rest.ts';
import { EXECUTOR_ID, PLUGIN_NAME, SOURCE_ID } from './shared/descriptor.ts';
import { longbridgeManifests } from './shared/manifest.ts';
import type { CtxLike } from './shared/context.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = PLUGIN_NAME;

/** 行情/执行/详情都由 `ctx.invest` 注册；缺席任何一个服务不应把宿主启动链拖下去。 */
export const inject = ['invest'];

/**
 * 把执行器的工作区出站面折成长桥需要的形状。
 *
 * 每次请求都重新取一次 `egress`:代理是用户随时会改的设置。
 * @param scope - 工作区作用域。
 * @returns `fetchOf`。
 */
function fetchOf(scope: ExecutorScope): (account: TradingAccount) => Promise<LongbridgeFetch> {
  return async (account) => {
    const egress: EgressFetch = await scope.egress(account.connectionId);
    return async (url, init) => {
      const response = await egress(url, init);
      return { status: response.status, text: () => response.text() };
    };
  };
}

/**
 * 插件入口。
 *
 * 三个面各自动态注入、各自告警:任何一个服务缺席都不该把宿主启动链拖下去。
 * @param ctx - 宿主插件 context。
 */
export function apply(ctx: InvestHostCtx & CtxLike): void {
  if (typeof ctx.effect !== 'function' || ctx.invest === undefined) {
    console.warn('[dsh-invest-provider-longbridge] ctx.invest 不可用,行情源未注册');
  } else {
    const execution: ExecutionFacet = {
      caps: {
        modes: ['testnet', 'live'],
        markets: ['stock'],
        methods: ['createOrder', 'cancelOrder', 'fetchBalance', 'fetchPositions', 'fetchOrders', 'fetchMyTrades'],
      },
      credential: LONGBRIDGE_CREDENTIAL_FIELDS,
      adapter: createLongbridgeExchange(),
      create(mode, scope) {
        return {
          ...createLongbridgeExecutor({ fetchOf: fetchOf(scope), now: scope.now }),
          id: `${mode}:${SOURCE_ID}:stock`,
          mode,
          modes: [mode],
        };
      },
    };
    const detail: DetailFacet = (() => {
      const provider = longbridgeDetailProvider();
      const shim = (port: EgressPort) => ({
        fetchJson: port.fetchJson,
        now: Date.now,
        warn: (message: string) => console.warn(`[dsh-invest-provider-longbridge] ${message}`),
      });
      return {
        caps: { sections: ['depth', 'news', 'profile'] },
        priority: provider.priority ?? 100,
        accepts: (ref) => provider.accepts({ venue: ref.venue, ticker: ref.symbol }),
        depth: (q, port) => provider.depth!(q, shim(port)),
        news: (q, port) => provider.news!(q, shim(port)),
        profile: (q, port) => provider.profile!(q, shim(port)),
      };
    })();
    ctx.effect(() => ctx.invest.provideVenues(longbridgeManifests({}, execution, detail)), 'longbridge:venues');
  }

}
