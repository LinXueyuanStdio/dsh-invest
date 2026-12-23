/**
 * 执行器界面：共用票据与卡片骨架，按本方场馆配置注册。
 *
 * @module dsh-invest-provider-twse/client/executor-ui
 */

import { nameAndCodeIdentity, registerProviderExecutorUi } from 'dsh-invest-executor-ui';

/** 注册本提供方的执行器界面。 */
export function registerTwseExecutorUi(ctx: { readonly effect?: (fn: () => () => void, label?: string) => void }): void {
  registerProviderExecutorUi(ctx, {
    patterns: ['twse'],
    effectLabel: 'twse:executor-ui',
    provider: 'twse',
    mark: '台',
    accent: '#2563eb',
    name: "台交所",
    symbolIdentity: nameAndCodeIdentity,
  });
}
