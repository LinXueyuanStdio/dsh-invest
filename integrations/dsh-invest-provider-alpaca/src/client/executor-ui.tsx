/**
 * 执行器界面：共用票据与卡片骨架，按本方场馆配置注册。
 *
 * @module dsh-invest-provider-alpaca/client/executor-ui
 */

import { nameAndCodeIdentity, registerProviderExecutorUi } from 'dsh-invest-executor-ui';

/** 注册本提供方的执行器界面。 */
export function registerAlpacaExecutorUi(ctx: { readonly effect?: (fn: () => () => void, label?: string) => void }): void {
  registerProviderExecutorUi(ctx, {
    patterns: ['alpaca'],
    effectLabel: 'alpaca:executor-ui',
    provider: 'alpaca',
    mark: 'A',
    accent: '#f5c542',
    name: "Alpaca",
    symbolIdentity: nameAndCodeIdentity,
  });
}
