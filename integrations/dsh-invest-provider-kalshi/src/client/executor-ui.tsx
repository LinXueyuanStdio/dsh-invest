/**
 * 执行器界面：共用票据与卡片骨架，按本方场馆配置注册。
 *
 * @module dsh-invest-provider-kalshi/client/executor-ui
 */

import { predictionIdentity, registerProviderExecutorUi } from 'dsh-invest-executor-ui';

/** 注册本提供方的执行器界面。 */
export function registerKalshiExecutorUi(ctx: { readonly effect?: (fn: () => () => void, label?: string) => void }): void {
  registerProviderExecutorUi(ctx, {
    patterns: ['kalshi'],
    effectLabel: 'kalshi:executor-ui',
    provider: 'kalshi',
    mark: 'K',
    accent: '#2f855a',
    name: "Kalshi",
    prediction: 'yes',
    symbolIdentity: predictionIdentity,
  });
}
