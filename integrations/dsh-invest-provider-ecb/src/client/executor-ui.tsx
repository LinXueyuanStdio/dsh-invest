/**
 * 执行器界面：共用票据与卡片骨架，按本方场馆配置注册。
 *
 * @module dsh-invest-provider-ecb/client/executor-ui
 */

import { nameAndCodeIdentity, registerProviderExecutorUi } from 'dsh-invest-executor-ui';

/** 注册本提供方的执行器界面。 */
export function registerEcbExecutorUi(ctx: { readonly effect?: (fn: () => () => void, label?: string) => void }): void {
  registerProviderExecutorUi(ctx, {
    patterns: ['ecb.fx'],
    effectLabel: 'ecb:executor-ui',
    provider: 'ecb',
    mark: 'E',
    accent: '#1b6ec2',
    name: "ECB 汇率",
    symbolIdentity: nameAndCodeIdentity,
  });
}
