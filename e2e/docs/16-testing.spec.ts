/**
 * 文档截图：16-testing 测试
 *
 * 轨迹：插件页：组件状态
 */
import { expect, test } from '@playwright/test';
import { passModalGates } from '../support/gates.ts';
import { docShot, prepareSurface, scrollTo } from './helpers.ts';

test.describe('US-DOCS 16-testing 测试', () => {
  test('插件页：组件状态', async ({ page }, testInfo) => {
    await prepareSurface(page, 'plugin');
    const components = page.getByRole('heading', { name: /^Components$|^组件$/ });
    await scrollTo(page, components);
    await passModalGates(page);
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await components.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    // 宿主不再提供 Source 标题，取组件标题和前几行，避免截到本机路径。
    await docShot(page, testInfo, '16-testing', {
      target: 'viewport',
      clipFrom: components,
      clipHeight: 360,
    });
  });
});
