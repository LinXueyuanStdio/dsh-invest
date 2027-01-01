import { MarketVisibilityContext, useElementVisible } from '../visibility.ts';
import { useContext, useRef, type ReactNode } from 'react';
import { useMasonrySpan } from 'dsh-invest-ui-primitives';
import { CARD_SCENES, type CardId } from '../card-scenes.ts';
import type { ModulePrefsView } from '../module-prefs.ts';

/** 和发现页共用实测行高。无观察器时退回自然高度。 */
export function ModuleGrid({ children, columns = 6 }: {
  readonly children: ReactNode;
  readonly columns?: number;
}): ReactNode {
  return (
    <div className="dsh-invest-market-module-grid" data-measured={columns > 1 && typeof ResizeObserver !== 'undefined'}
      style={{ '--market-columns': Math.max(1, columns) } as React.CSSProperties}>
      {children}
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
  readonly order?: number;
} & (
  | { readonly id: CardId; readonly prefs: ModulePrefsView; readonly scenes?: never }
  | { readonly id: string; readonly prefs?: never; readonly scenes: readonly string[] }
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
  const enabled = props.prefs?.enabled(props.id) ?? true;
  const span = useMasonrySpan(ref, enabled && !props.hidden && typeof ResizeObserver !== 'undefined');
  if (!enabled) return null;
  const scenes = props.scenes ?? CARD_SCENES[props.id];
  return (
    <div
      ref={ref}
      className="dsh-invest-market-module"
      data-module-slot={props.id}
      data-scene={scenes[0]}
      data-scenes={scenes.join(' ')}
      data-wide={props.wide}
      data-full={props.full}
      data-current={props.current}
      onFocus={props.onFocus}
      style={{
        order: props.order ?? props.prefs?.order(props.id),
        display: props.hidden ? 'none' : undefined,
        '--market-rows': span,
      } as React.CSSProperties}
    >
      {props.visibleOnly ? <VisibleCard root={ref}>{props.children}</VisibleCard> : props.children}
    </div>
  );
}

/** 单独打开的研究面板仍由容器宽度决定内部行列。 */
export function ScenePanel({ scene, children }: { readonly scene: string; readonly children: ReactNode }) {
  return <ModuleGrid columns={1}><ModuleTile id={scene} scenes={[scene]} full>{children}</ModuleTile></ModuleGrid>;
}
