/**
 * 文档截图：01-quickstart 快速开始
 *
 * 轨迹：首页：投资 tab 的默认落点
 */
import { test } from '@playwright/test';
import { docShot, prepareSurface } from './helpers.ts';

test.describe('US-DOCS 01-quickstart 快速开始', () => {
  test('首页：投资 tab 的默认落点', async ({ page }, testInfo) => {
    await prepareSurface(page, 'home');
    await docShot(page, testInfo, '01-quickstart', { widths: ['wide', 'medium', 'narrow'] });
  });
});
