/**
 * 执行器界面：共用票据与卡片骨架，按本方场馆配置注册。
 *
 * @module dsh-invest-provider-sse/client/executor-ui
 */

import { nameAndCodeIdentity, registerProviderExecutorUi } from 'dsh-invest-executor-ui';

/** 注册本提供方的执行器界面。 */
export function registerSseExecutorUi(ctx: { readonly effect?: (fn: () => () => void, label?: string) => void }): void {
  registerProviderExecutorUi(ctx, {
    patterns: ['sse'],
    effectLabel: 'sse:executor-ui',
    provider: 'sse',
    mark: '沪',
    accent: '#c53030',
    name: "上交所",
    symbolIdentity: nameAndCodeIdentity,
  });
}
