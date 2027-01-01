import { createContext, useContext } from 'react';
import { SceneSourceSetup, useSceneCardMenu, type SceneCardContext } from 'dsh-invest/client';
import type { HomeCardResolved } from '../../shared/cards.ts';
import { interpolate } from '../i18n.ts';
import { DICT_ZH, type DictKey } from '../i18nZh.ts';
import { DICT_EN } from '../i18nEn.ts';

export type HomeSourceServices = Pick<SceneCardContext, 'preferences' | 'sceneSelection' | 'seat'>;
export const HomeSources = createContext<HomeSourceServices>({});

/** 展示实际供数帧。卡片的 variant 属于布局，和工作区的 scene 选源分开。 */
export function useHomeSources(scene: HomeCardResolved | undefined, source: string | undefined,
  unconfigured: boolean, locale: string | undefined, title: string, customize?: () => void) {
  const services = useContext(HomeSources);
  const dict = locale === 'en' ? DICT_EN : DICT_ZH;
  const context: SceneCardContext = {
    ...services,
    text: (key, params) => interpolate(dict[key as DictKey] ?? key, params),
    title: () => title,
    sourceName(id) {
      // 这个 dataset 沿用东财的卡片 id，原始日历和详情脚注都来自华尔街见闻。
      if (id === 'eastmoney:calendar') return dict['source.wallstreetcn'];
      const provider = id.split(':')[0]!;
      const key = provider === 'market' ? 'source.aggregate' : 'source.' + provider;
      return dict[key as DictKey] ?? provider;
    },
  };
  const name = source ? context.sourceName(source) : '';
  const paramsKey = JSON.stringify(scene?.params ?? {});
  const actions = useSceneCardMenu(context, scene ? [{
    scene: scene.id, paramsKey, id: source ?? '', name, unconfigured,
  }] : [], customize);
  const label = actions.prompt ?? (name || dict['source.select']);
  const badge = actions.onClick
    ? <button type="button" data-source={source} className="dsh-invest-home-card-source" aria-haspopup="menu"
        aria-expanded={actions.expanded} title={source ?? dict['source.select']} onClick={actions.onClick}>
        {label}
      </button>
    : name && <span className="dsh-invest-home-card-source">{name}</span>;
  const setup = scene && unconfigured
    ? <SceneSourceSetup context={context} className="dsh-invest-home-source-setup"
        requests={[{ scene: scene.id, key: paramsKey }]} />
    : null;
  return { events: actions.events, menu: actions.menu, badge, setup };
}
