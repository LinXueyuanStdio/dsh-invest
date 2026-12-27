import type { Page } from '@playwright/test';

const red = 'rgb(246, 70, 93)';
const green = 'rgb(14, 203, 129)';
export const marketPalettes = [['intl', green, red], ['cn', red, green]] as const;

export async function setMarketColors(page: Page, up: string, down: string): Promise<void> {
  await page.evaluate(({ up, down }) => {
    document.documentElement.style.setProperty('--dsh-invest-up', up);
    document.documentElement.style.setProperty('--dsh-invest-down', down);
  }, { up, down });
}
