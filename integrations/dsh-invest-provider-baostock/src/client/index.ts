import { nameAndCodeIdentity, registerProviderExecutorUi } from 'dsh-invest-executor-ui';

export const name = 'dsh-invest-provider-baostock';

export function apply(ctx: Parameters<typeof registerProviderExecutorUi>[0]): void {
  registerProviderExecutorUi(ctx, {
    provider: 'baostock',
    patterns: ['baostock.*'],
    effectLabel: 'baostock:executor-ui',
    name: (id) => id.includes('.sz.') ? 'BaoStock 深市' : 'BaoStock 沪市',
    mark: 'B',
    accent: '#007c79',
    symbolIdentity: nameAndCodeIdentity,
  });
}
