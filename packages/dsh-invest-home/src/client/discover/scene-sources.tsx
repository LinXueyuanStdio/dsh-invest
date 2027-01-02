import { createContext, useContext, type ReactNode } from 'react';
import { KeyRound, RotateCw } from 'lucide-react';
import { SceneSourceSetup, useSceneCardMenu, type SceneCardContext } from 'dsh-invest/client';
import type { TabSceneSourceProps } from '../tab.ts';
import type { HomeCardData, HomeCardResolved } from '../../shared/cards.ts';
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
        aria-expanded={actions.expanded} data-scene={scene?.id} title={source ?? dict['source.select']} onClick={actions.onClick}>
        {label}
      </button>
    : name && <span className="dsh-invest-home-card-source">{name}</span>;
  const setup = scene && unconfigured
    ? <SceneSourceSetup context={context} className="dsh-invest-home-source-setup"
        requests={[{ scene: scene.id, key: paramsKey }]} />
    : null;
  return { events: actions.events, menu: actions.menu, badge, setup };
}

/** 发现页卡片和详情页从同一类数据帧读取来源与配置状态。 */
export function useCardSources(scene: HomeCardResolved | undefined, data: HomeCardData | undefined,
  locale: string | undefined, title: string, customize?: () => void) {
  const unconfigured = data?.status === 'error' && data.code === 'unconfigured';
  const source = data?.status === 'ready' || data?.status === 'empty' ? data.source : undefined;
  const actions = useHomeSources(scene, source, unconfigured, locale, title, customize);
  return { source, ...actions };
}

/** 叠层只占标题区域，右侧来源始终可点。 */
export function TabHeading({ children, status, locale }: {
  children: ReactNode;
  status?: TabSceneSourceProps['status'];
  locale?: string;
}) {
  const retry = (locale === 'en' ? DICT_EN : DICT_ZH)['card.retry'];
  return <div className="dsh-invest-home-heading">
    {status && <span className="dsh-invest-home-card-status" role="status">
      <small title={status.title ?? status.label}>{status.label}</small>
      {status.retry && <button type="button" className="dsh-invest-home-card-retry" data-card-interactive="true"
        title={status.title ? retry + ' · ' + status.title : retry} aria-label={retry} onClick={status.retry}>
        <RotateCw size={13} aria-hidden="true" />
      </button>}
    </span>}
    {children}
  </div>;
}

/** 供首页扩展 tab 与资讯子场景使用。入口和配置提示都沿用当前首页的席位。 */
export function TabSceneSource({ scene, params, title, source, unconfigured, locale, compact, status }: TabSceneSourceProps) {
  const { events, badge, menu, setup } = useHomeSources({ via: 'scene', id: scene, params },
    source, !!unconfigured, locale, title);
  if (!badge && !setup && !status) return null;
  return <div {...events} className="dsh-invest-home-tab-source" data-source-scene={scene}>
    <TabHeading status={status} locale={locale}><span>{title}</span></TabHeading>
    {compact && setup && <KeyRound size={13} aria-hidden="true" />}
    {badge}
    {menu}
    {(!compact || !badge) && setup}
  </div>;
}
