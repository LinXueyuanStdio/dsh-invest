import type { InvestHostCtx } from 'dsh-invest';
import { manifest } from './shared/manifest.ts';

export const name = '__package__';
export const inject = ['invest'];

export function apply(ctx: InvestHostCtx): void {
  // 让宿主在禁用或重载插件时撤销整批注册。
  ctx.effect(() => ctx.invest.provideVenues([{ ...manifest, plugin: name }]), '__slug__:venues');
}
