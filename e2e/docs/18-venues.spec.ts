/**
 * 文档截图：18-venues Venue 清单
 *
 * 轨迹：设置 → 提供商配置：已注册的源
 */
import { test } from '@playwright/test';
import { docShot, prepareSurface } from './helpers.ts';

test.describe('US-DOCS 18-venues Venue 清单', () => {
  test('设置 → 提供商配置：已注册的源', async ({ page }, testInfo) => {
    await prepareSurface(page, 'providers-list');
    await docShot(page, testInfo, '18-venues', { target: 'dialog' });
  });
});
