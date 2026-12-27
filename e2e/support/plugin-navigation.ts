import type { Page } from '@playwright/test';

/** 0.4 起插件名与全局面板同名，限定在插件导航内。旧宿主用带动作名的卡片。 */
export function investPluginEntry(page: Page, bundle: 'core' | 'workbench' = 'core') {
  const navigation = page.getByRole('navigation', { name: /^(Plugin navigation|插件导航)$/ });
  const name = bundle === 'core' ? /^(投资|Invest)$/ : /^(DSH Invest Workbench|大烧货投资)/;
  const legacy = bundle === 'core' ? /^(View|查看) (投资|Invest)$/ : /^(View|查看) (DSH Invest Workbench|大烧货投资)/;
  return navigation.getByRole('button', { name }).or(page.getByRole('button', { name: legacy })).first();
}
