import type { InvestSeam } from 'dsh-invest';
import { isSeries, sceneId, sourceId, title } from './shared/sentiment.ts';

export const name = '__package__';

interface HostContext {
  inject(deps: string[], attach: (service: { get(key: string): unknown }) => (() => void) | void): unknown;
}

export function apply(ctx: HostContext) {
  ctx.inject(['invest'], service => {
    const invest = service.get('invest') as InvestSeam | undefined;
    if (!invest?.provideScene || !invest.provideSceneBinding) return;
    const removeScene = invest.provideScene({
      id: sceneId, version: 1, title, minIntervalMs: 3_600_000,
      validate: data => isSeries(data) || 'Expected daily sentiment readings in chronological order',
    });
    try {
      const unbind = invest.provideSceneBinding({ scene: sceneId, sceneVersion: 1, source: sourceId, plugin: name });
      return () => { unbind(); removeScene(); };
    } catch (error) {
      removeScene();
      throw error;
    }
  });
}
