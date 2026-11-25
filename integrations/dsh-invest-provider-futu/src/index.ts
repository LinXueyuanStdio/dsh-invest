import type { InvestHostCtx } from 'dsh-invest';
import { PLUGIN_NAME } from './shared/descriptor.ts';
import { futuManifests } from './shared/manifest.ts';

export const name = PLUGIN_NAME;
export const inject = ['invest'];

export function apply(ctx: InvestHostCtx): void {
  ctx.effect(
    () => ctx.invest.provideVenues(futuManifests().map((manifest) => ({ ...manifest, plugin: PLUGIN_NAME }))),
    'futu:venues',
  );
}
