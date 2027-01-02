import type { InvestHostCtx } from 'dsh-invest';
import { dataset } from './host/dataset.ts';

export const name = '__package__';
export const inject = ['invest'];

export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideDataset({ ...dataset, plugin: name }), dataset.id);
}
