/**
 * 文档截图：04-watchlist 自选
 *
 * 轨迹：自选：分组、表格与行情
 */
import { test } from '@playwright/test';
import { docShot, prepareSurface } from './helpers.ts';

test.describe('US-DOCS 04-watchlist 自选', () => {
  test('自选：分组、表格与行情', async ({ page }, testInfo) => {
    await prepareSurface(page, 'watchlist');
    await docShot(page, testInfo, '04-watchlist');
  });
});
