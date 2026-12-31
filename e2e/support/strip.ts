import { expect, test, type Locator, type Page } from '@playwright/test';
import { touchDrag } from './touch.ts';

/** 短组一行放下即可。长组用真触摸验证横滑只移动标签，不带走外层翻页器。 */
export async function checkStrip(page: Page, row: Locator, name: string): Promise<void> {
  for (const [width, height] of [[390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await row.scrollIntoViewIfNeeded();
    await expect(row).toBeInViewport();
    const box = (await row.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(40);
    expect(box.height).toBeLessThanOrEqual(50);
    const overflow = await row.evaluate(el => {
      const panel = el.closest('[role="tabpanel"]')!;
      return {
        row: el.scrollWidth - el.clientWidth,
        clipped: [...el.querySelectorAll('button')].some(button => button.scrollWidth > button.clientWidth + 1),
        panel: panel.scrollWidth - panel.clientWidth,
        page: document.documentElement.scrollWidth - innerWidth,
      };
    });
    expect(overflow.panel).toBeLessThanOrEqual(1);
    expect(overflow.page).toBe(0);
    expect(overflow.clipped).toBe(false);
    if (width === 390) {
      await page.screenshot({ path: test.info().outputPath(name + '-390.png'), animations: 'disabled' });
    } else if (overflow.row > 1) {
      await touchDrag(page, box, { from: 0.85, to: 0.15 });
      await expect.poll(() => row.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
      await expect(row).toBeInViewport();
    }
  }
}
