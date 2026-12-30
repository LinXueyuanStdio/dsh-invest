import { expect } from 'vitest';
import { flush } from './kit.ts';

export async function choose(triggerId: string, label: string): Promise<void> {
  const trigger = document.querySelector<HTMLButtonElement>(`[data-testid="${triggerId}"]`)!;
  expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
  await flush(() => { trigger.click(); });
  const option = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === label);
  expect(option).toBeDefined();
  await flush(() => { option!.click(); });
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
}
