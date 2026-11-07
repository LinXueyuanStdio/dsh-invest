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
  EgressFetch,
  ExecutorScope,
  SourceRegistrationLike,
  TradingAccount,
} from 'dsh-invest';
import { longbridgeDetailProvider } from './host/detail.ts';
import { createLongbridgeExchange } from './host/exchange.ts';
import { createLongbridgeExecutor } from './host/executor.ts';
import type { LongbridgeFetch } from './host/rest.ts';
import { createLongbridgeVenue } from './host/venue.ts';
import {
  EXECUTOR_ID,
  PLUGIN_NAME,
  SOURCE_DESCRIPTION,
  SOURCE_ID,
  SOURCE_LABEL,
} from './shared/descriptor.ts';
import { registerAll, type CtxLike } from './shared/register.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = PLUGIN_NAME;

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
export function apply(ctx: CtxLike): void {
  const source: SourceRegistrationLike = {
    descriptor: {
      id: SOURCE_ID,
      label: SOURCE_LABEL,
      description: SOURCE_DESCRIPTION,
      // 没有全量标的目录(长桥只给「按市场+类别」的可交易列表),所以不参与筛股。
      assetClass: 'equity',
      marketType: 'stock',
      order: 11,
      defaultInstrument: 'LONGBRIDGE.HOST:700.HK',
    },
    venue: createLongbridgeVenue(),
  };
  registerAll(ctx, {
    sources: [source],
    executorFactories: (['testnet', 'live'] as const).map((mode) => ({
      id: `${mode}:longbridge:stock`,
      venue: SOURCE_ID,
      mode,
      create: (scope) => ({
        ...createLongbridgeExecutor({ fetchOf: fetchOf(scope), now: scope.now }),
        id: `${mode}:longbridge:stock`,
        mode,
        modes: [mode],
      }),
    })),
    exchange: createLongbridgeExchange(),
    details: [longbridgeDetailProvider()],
  });
}
