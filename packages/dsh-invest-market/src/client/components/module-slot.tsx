import { MarketVisibilityContext, useElementVisible } from '../visibility.ts';
import { createContext, useContext, useRef, type ReactNode } from 'react';
import { useMasonrySpan } from 'dsh-invest-ui-primitives';
import { CARD_SCENES, type CardId } from '../card-scenes.ts';
import type { ModulePrefsView } from '../module-prefs.ts';
import type { LocaleSource } from '../i18n.ts';
import { ModuleHandleContext } from './module-handle.tsx';
import { OpenSettings } from './settings-dialog.tsx';

const GridContext = createContext<LocaleSource | undefined>(undefined);

/** 和发现页共用实测行高。无观察器时退回自然高度。 */
export function ModuleGrid({ children, columns = 6, localeSource }: {
  readonly children: ReactNode;
  readonly columns?: number;
  readonly localeSource?: LocaleSource;
}): ReactNode {
  return (
    <div className="dsh-invest-market-module-grid" data-measured={columns > 1 && typeof ResizeObserver !== 'undefined'}
      style={{ '--market-columns': Math.max(1, columns) } as React.CSSProperties}>
      <GridContext.Provider value={localeSource}>
        {children}
      </GridContext.Provider>
    </div>
  );
}

type TileProps = {
  readonly children: ReactNode;
  readonly visibleOnly?: boolean;
  readonly wide?: boolean;
  readonly full?: boolean;
  readonly hidden?: boolean;
  readonly current?: boolean;
  readonly onFocus?: () => void;
} & (
  | { readonly id: CardId; readonly prefs: ModulePrefsView; readonly scenes?: never; readonly members?: never }
  | { readonly id: string; readonly prefs?: never; readonly scenes: readonly string[]; readonly members?: never }
  | { readonly id: string; readonly prefs: ModulePrefsView; readonly scenes: readonly string[]; readonly members: readonly CardId[] }
);

// 观察卡片外壳。只暂停子树订阅，不卸载内容或丢掉用户已选择的周期。
function VisibleCard({ root, children }: { root: { current: Element | null }; children: ReactNode }) {
  const active = useContext(MarketVisibilityContext);
  const visible = useElementVisible(root, true);
  return <MarketVisibilityContext.Provider value={active && visible}>{children}</MarketVisibilityContext.Provider>;
}

/** 隐藏配置项卸载子树，临时筛选只隐藏，保留排序和搜索词。 */
export function ModuleTile(props: TileProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  const localeSource = useContext(GridContext);
  const customize = useContext(OpenSettings);
  const enabled = props.prefs?.enabled(props.id) ?? true;
  const span = useMasonrySpan(ref, enabled && !props.hidden && typeof ResizeObserver !== 'undefined');
  if (!enabled) return null;
  const scenes = props.scenes ?? CARD_SCENES[props.id];
  const { prefs } = props;
  const ids = props.members ?? [props.id];
  const order = prefs?.order(ids[0] ?? props.id);
  const handle = localeSource && prefs ? {
    localeSource,
    reorder: prefs.reorder,
    customize: () => customize({ pageKey: prefs.pageKey, id: ids[0] ?? props.id }),
  } : null;
  return (
    <div
      ref={ref}
      className="dsh-invest-market-module"
      data-module-slot={props.id}
      data-sort-ids={handle ? ids.join(' ') : undefined}
      data-scene={scenes[0]}
      data-scenes={scenes.join(' ')}
      data-wide={props.wide}
      data-full={props.full}
      data-current={props.current}
      onFocus={props.onFocus}
      style={{
        order,
        display: props.hidden ? 'none' : undefined,
        '--market-rows': span,
      } as React.CSSProperties}
    >
      <ModuleHandleContext.Provider value={handle}>
        {props.visibleOnly ? <VisibleCard root={ref}>{props.children}</VisibleCard> : props.children}
      </ModuleHandleContext.Provider>
    </div>
  );
}

/** 单独打开的研究面板仍由容器宽度决定内部行列。 */
export function ScenePanel({ scene, children }: { readonly scene: string; readonly children: ReactNode }) {
  return <ModuleGrid columns={1}><ModuleTile id={scene} scenes={[scene]} full>{children}</ModuleTile></ModuleGrid>;
}
