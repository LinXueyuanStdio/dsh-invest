import { DETAIL_DATASET_IDS, DETAIL_SCENES } from '../../shared/detail.ts';
import {
  SESSION_VIEW_SCENE, SESSION_VIEW_DATASET_ID, SESSION_JOURNAL_SCENE, SESSION_JOURNAL_DATASET_ID,
  SESSION_LIST_SCENE, SESSION_LIST_DATASET_ID,
} from '../../shared/invest/session.ts';
import type { DatasetProvider } from '../../shared/invest/dataset.ts';
import type { InvestRuntime } from './runtime.ts';

const pages = new Map<string, string>([
  [DETAIL_DATASET_IDS.news, DETAIL_SCENES.news],
  [DETAIL_DATASET_IDS.announcements, DETAIL_SCENES.announcements],
  [DETAIL_DATASET_IDS.profile, DETAIL_SCENES.profile],
  [SESSION_VIEW_DATASET_ID, SESSION_VIEW_SCENE],
  [SESSION_JOURNAL_DATASET_ID, SESSION_JOURNAL_SCENE],
  [SESSION_LIST_DATASET_ID, SESSION_LIST_SCENE],
]);

/** 详情服务已经合并了来源。会话推送保留原有 latest / journal 投递语义。 */
export function providePageScenes(
  runtime: Pick<InvestRuntime, 'provideScene' | 'provideSceneBinding'>,
  providers: readonly DatasetProvider[],
) {
  const stops: Array<() => void> = [];
  const dispose = () => { for (const stop of stops.splice(0).reverse()) stop(); };
  try {
    for (const provider of providers) {
      const id = pages.get(provider.id);
      if (!id) continue;
      stops.push(runtime.provideScene({
        id, title: provider.title, version: 1, accept: [provider.id], push: !!provider.subscribe,
        validate: value => (id === SESSION_LIST_SCENE ? Array.isArray(value) : value !== null && typeof value === 'object')
          || 'Invalid page payload',
      }));
      stops.push(runtime.provideSceneBinding({ scene: id, sceneVersion: 1, source: provider.id, plugin: 'dsh-invest' }));
    }
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  }
}
