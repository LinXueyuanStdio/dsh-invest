import { createContext, useContext } from 'react';
import { useSceneCardMenu, type SceneCardContext, type SceneCardFrame } from 'dsh-invest/client';
import { MARKET_SCENES } from '../../shared/scenes.ts';
import { DICT_ZH, type Translate } from '../i18n.ts';
import type { MarketInvestService } from '../types.ts';
import { ModuleHandleContext } from './module-handle.tsx';

export interface CardMenuServices extends Pick<MarketInvestService, 'preferences' | 'sceneSelection'> {
  seat?: 'tab' | 'main';
}
type Context = CardMenuServices & { t: Translate; locale: string };
export const CardMenuContext = createContext<Context | null>(null);
export type { SceneCardFrame as Frame } from 'dsh-invest/client';

export function sourceName(id: string, t: Translate): string {
  const provider = id.split(':')[0]!;
  if (provider === 'market') return t('source.aggregate');
  const key = 'source.' + provider;
  return Object.hasOwn(DICT_ZH, key) ? t(key) : provider;
}

export function cardSources(context: Context | null, t: Translate): SceneCardContext {
  return {
    ...context,
    text: t,
    sourceName: id => sourceName(id, t),
    title: id => MARKET_SCENES.find(item => item.id === id)
      ?.title[context?.locale.startsWith('zh') ? 'zh' : 'en'].split(' > ').at(-1) ?? id,
  };
}

export function useCardMenu(frames: SceneCardFrame[], shared: boolean) {
  const context = useContext(CardMenuContext);
  const handle = useContext(ModuleHandleContext);
  return useSceneCardMenu(!context || shared ? null : cardSources(context, context.t), frames, handle?.customize);
}
