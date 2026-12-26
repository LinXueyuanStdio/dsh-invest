import { expect, type Locator } from '@playwright/test';

export const configured = Boolean(process.env.HITHINK_FINANCE_API_KEY?.trim());
export const timeout = 30_000;

export async function select(panel: Locator, id: string) {
  const button = panel.locator(`[data-segment="${id}"]`);
  await button.click({ timeout });
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

export function result(panel: Locator, view: string) {
  return panel.locator(`[data-research="${view}"]`);
}
