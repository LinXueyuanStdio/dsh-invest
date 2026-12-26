/**
 * 一个模块的渲染槽：被设置隐藏时返回 null，否则用 CSS `order` 排在设置里的位置。
 *
 * 页面和卡片网格都用 `order` 决定模块先后。隐藏时不挂载子组件，订阅随之消失。
 *
 * @module dsh-invest-market/client/components/module-slot
 */

import { useRef, type ReactNode } from 'react';
import { useMasonrySpan } from 'dsh-invest-ui-primitives';
import type { ModulePrefsView } from '../module-prefs.ts';

interface SlotProps {
  readonly prefs: ModulePrefsView;
  readonly id: string;
  readonly children: ReactNode;
}

/** 筛选暂时无匹配时仅隐藏，保留搜索词和排序。 */
export function ModuleSlot(props: SlotProps & { readonly hidden?: boolean }): ReactNode {
  const { prefs, id, children } = props;
  if (!prefs.enabled(id)) return null;
  return (
    <div className="dsh-invest-market-module" style={{ order: prefs.order(id), display: props.hidden ? 'none' : undefined }} data-module-slot={id}>
      {children}
    </div>
  );
}

/** 和发现页共用实测行高。无观察器环境由 CSS 退回自然高度。 */
export function ModuleGrid({ children }: { readonly children: ReactNode }): ReactNode {
  return (
    <div className="dsh-invest-market-module-grid" data-measured={typeof ResizeObserver !== 'undefined'}>
      {children}
    </div>
  );
}

/** 卡片本身是宽度容器，让内部榜单随卡宽折行。 */
export function ModuleTile({ prefs, id, children, wide }: SlotProps & { readonly wide?: boolean }): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  const enabled = prefs.enabled(id);
  const span = useMasonrySpan(ref, enabled && typeof ResizeObserver !== 'undefined');
  if (!enabled) return null;
  return (
    <div
      ref={ref}
      className="dsh-invest-market-module"
      data-module-slot={id}
      data-wide={wide}
      style={{ order: prefs.order(id), gridRowEnd: `span ${span}` }}
    >
      {children}
    </div>
  );
}
