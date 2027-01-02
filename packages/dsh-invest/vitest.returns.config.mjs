import { defineConfig } from 'vitest/config';
import { primitiveStubAlias, workspaceSourceAlias } from './vitest.config.ts';

// 只在契约检查中观察 run；复用各包既有的离线场景和测试替身。
export default defineConfig({
  resolve: { alias: [...workspaceSourceAlias, ...primitiveStubAlias] },
  test: {
    reporters: ['dot'],
    globalSetup: ['tests/returns/coverage.mjs'],
    setupFiles: ['tests/host/setup.ts', 'tests/returns/observe.mjs'],
    include: [
      'tests/returns/*.spec.ts',
      'tests/host/actions/{tool,settings,provider-config-flow,detail}.spec.ts',
      'tests/host/{backtest/backtest,backtest/chart-actions,catalog/actions,charts/actions,quotes/actions,lake/routes,onboarding-routes}.spec.ts',
      'tests/host/data/{resources,financial-context,subscriptions}.spec.ts',
      'tests/host/trading/{actions,executor-actions,executor-automation-actions}.spec.ts',
      'tests/client/{chart/actions,detail-chart-actions}.spec.ts',
      '../dsh-invest-{ai,canvas,home,schedule,watchlist}/tests/host/actions.spec.ts',
      '../dsh-invest-schedule/tests/host/price-alert-actions.spec.ts',
      '../dsh-invest-watchlist/tests/host/{dynamic,ai}.spec.ts',
      '../dsh-invest-indicator/tests/{host/indicator-actions,client/indicator-agent-actions}.spec.ts',
      '../../apps/dsh-invest-app-world/tests/host/actions.spec.ts',
      '../../integrations/dsh-invest-provider-{eastmoney,finnhub}/tests/actions.spec.ts',
    ],
  },
});
