/** 独立进程只供数一次，退出后测试进程只能通过 SQLite 找回这一帧。 */
import { createDatasetHub } from '../../../../../src/host/invest/datasets/hub.ts';
import { createDatasetReader } from '../../../../../src/host/invest/datasets/read.ts';
import { createDatasetSnapshotStore } from '../../../../../src/host/invest/datasets/snapshot-store.ts';
import { createSceneRegistry } from '../../../../../src/host/invest/scenes/registry.ts';
import { createSceneRuntime } from '../../../../../src/host/invest/scenes/runtime.ts';
import { createSceneStatsStore } from '../../../../../src/host/invest/scenes/stats.ts';

const file = process.argv[2];
if (!file) throw new Error('missing snapshot path');
const reader = createDatasetReader({
  port: { fetchJson: async () => { throw new Error('offline'); } },
  now: () => 1_000,
});
const provider = { id: 'demo:rows', title: { zh: '样本', en: 'Demo' }, read: async () => [42] };
const providerOf = () => provider;
const registry = createSceneRegistry();
const stats = createSceneStatsStore({ file: ':memory:' });
registry.provideScene({ id: 'market:sample', title: provider.title, version: 2, validate: data => Array.isArray(data) || 'invalid' });
registry.provideBinding({ scene: 'market:sample', sceneVersion: 2, source: provider.id });
const scenes = createSceneRuntime({ registry, stats, reader, providerOf });
const snapshots = createDatasetSnapshotStore({ file });
const hub = createDatasetHub({ providerOf, reader, scenes, snapshots, schedule: () => () => {} });
try {
  await new Promise<void>((resolve, reject) => {
    void hub.subscribe('market:sample', { limit: 1, symbol: 'A' }, 'work', {
      push: () => { resolve(); return true; },
      error: reject,
    }, 'scene').catch(reject);
  });
} finally {
  hub.dispose();
  snapshots.dispose();
  stats.dispose();
  registry.dispose();
  reader.dispose();
}
