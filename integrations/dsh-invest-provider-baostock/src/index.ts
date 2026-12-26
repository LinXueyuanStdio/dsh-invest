import type { InvestHostCtx } from 'dsh-invest';
import { BaoClient } from './host/client.ts';
import { baostockDatasets } from './host/datasets.ts';
import { baostockBindings } from './host/scene-adapt.ts';
import { PLUGIN } from './shared/dataset.ts';
import { baostockManifests } from './shared/manifest.ts';

export const name = PLUGIN;
export const inject = ['invest'];
export { baostockManifests, baostockDatasets, baostockBindings };

export function apply(ctx: InvestHostCtx): void {
  const client = new BaoClient();
  ctx.effect(() => ctx.invest.provideVenues(baostockManifests(client)), 'baostock:venues');
  ctx.effect(() => ctx.invest.provideDatasets(baostockDatasets(client)), 'baostock:datasets');
  for (const binding of baostockBindings) {
    ctx.effect(() => ctx.invest.provideSceneBinding(binding), 'baostock:' + binding.scene);
  }
}
