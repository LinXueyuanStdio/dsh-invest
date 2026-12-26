import type { InvestHostCtx } from 'dsh-invest';
import { categories, feeds, validPayload } from './scenes.ts';
export type { CalendarParams } from './scenes.ts';

export const name = 'dsh-invest-calendar';
export const inject = ['invest'];

const titles = {
  ipo: { zh: '日历 > 新股', en: 'Calendar > IPOs' },
  lockup: { zh: '日历 > 限售解禁', en: 'Calendar > Lock-up expiries' },
  macro: { zh: '日历 > 财经事件', en: 'Calendar > Economic events' },
};

export function apply(ctx: InvestHostCtx): void {
  for (const kind of categories) {
    const { id } = feeds[kind];
    ctx.effect(() => ctx.invest.provideScene({
      id, version: 1, title: titles[kind],
      minIntervalMs: kind === 'macro' ? 60_000 : 600_000,
      budgetMs: 8_000,
      validate: value => validPayload(kind, value) || 'Invalid calendar rows',
    }), id);
  }
}
