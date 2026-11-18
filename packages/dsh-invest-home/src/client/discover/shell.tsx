/**
 * 发现面外壳:选出一个发现面、兜住它、把布局与打开动作交给它。
 *
 * 三层责任,刻意不混:
 *
 *  1. **席位选择** —— 读 `dsh-invest-home.discover` 账本,priority 最低的一条生效。
 *  2. **布局控制面** —— 快照由 {@link useHomeLayout} 内部订阅,不经过 prop;默认面
 *     拿到 `config`,替换面也可以自己用 `data` 订阅自己要的数据。
 *  3. **逃生口** —— `?dsh-invest-home=default` 与本地 `SurfaceBoundary` 都只改本地
 *     选择,不写盘。
 *
 * ## 默认面怎么认
 *
 * **按 priority 认,不按 id 认**:single 席位本来就可以没有 id,拿「无 id」当默认面
 * 会把一个无 id 的下游替换面误认成默认面。默认面是 priority 1000 的条目
 * ({@link DEFAULT_DISCOVER_SURFACE_PRIORITY}),priority 更低的条目一律是替换面
 * (可以带 id 也可以不带)。`?default` 与错误回退都按这个优先级找回默认面。
 *
 * @module dsh-invest-home/client/discover/shell
 */

import {
  Component,
  createElement,
  useMemo,
  useState,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { HomeCardProps } from '../../shared/cards.ts';
import type { HomeLayoutPatch, HomeLayoutSnapshot } from '../../host/registry.ts';
import { HOME_CARDS_SLOT, HOME_DISCOVER_SLOT } from '../constants.ts';
import { asRecord } from '../services.ts';
import { readComponents, readSurface, useSlotEntries, type HomeSurface } from '../slots.ts';
import type { SlotsLike } from '../types.ts';
import { useHomeLayout, type HomeLayoutState } from './use-layout.ts';

/**
 * 默认发现面的兜底优先级,同时是**默认面的身份标记**。
 *
 * 比下游的 `0` 高:任何人都能用更低的 priority 整页替换;卸载后自动回到这里。
 * 默认面带不带 id 都不影响识别 —— 识别只看这个数。
 */
export const DEFAULT_DISCOVER_SURFACE_PRIORITY = 1000;

/**
 * 一个发现面收到的环境。
 *
 * **默认面**(priority 1000)额外收 `config` / `components`:它是卡片容器,需要布局
 * 行与单卡组件账本。**替换面**(priority 更低)是整页实现,自己决定版式与要订阅
 * 什么,不收这两项 —— 即使它没有 id 也一样。
 */
export interface DiscoverSurfaceProps {
  /** 发现 tab 是不是当前 tab;不活跃时发现面必须停掉自己的订阅/动画。 */
  readonly active: boolean;
  /** 宿主语言;本地化日期/数字时用,不要读 `navigator`。 */
  readonly locale?: string;
  readonly sessionId?: string;
  readonly workspace?: string;
  /** 浏览器数据面(只有 WS 推送,没有一次性读取)。 */
  readonly data: InvestDataApi;
  /** push 卡片详情;没有详情栈/详情组件时返回 false(Task 18 接真栈)。 */
  openCardDetail(cardId: string): boolean;
  /** 打开标的详情;没有标的详情服务时返回 false。 */
  openInstrument(instrumentId: string, template?: string): boolean;
  /** 切到一级导航页;没有导航壳时返回 false。 */
  openPage(pageId: string): boolean;
  /** 当前布局(只有默认面收)。 */
  readonly config?: HomeLayoutSnapshot;
  /** 单卡组件账本,按卡 id 取(只有默认面收)。 */
  readonly components?: ReadonlyMap<string, ComponentType<HomeCardProps>>;
  /** 布局写入口(只有默认面收):弹窗保存与拖拽排序共用同一条 PUT。 */
  readonly onSaveLayout?: (patch: HomeLayoutPatch) => Promise<HomeLayoutSnapshot>;
  /** 恢复默认(只有默认面收):`POST /reset`。 */
  readonly onResetLayout?: (baseRevision?: number) => Promise<HomeLayoutSnapshot>;
}

/** 发现面外壳的 props(快照由内部 hook 取,不从外部注入)。 */
export interface DiscoverShellProps extends Omit<DiscoverSurfaceProps, 'config' | 'components'> {
  /** 席位面;缺席时只剩默认占位。 */
  readonly slots?: SlotsLike;
}

/** 发现面出错时的本地回退。 */
interface SurfaceBoundaryProps {
  /** 替换面出错时切回默认面;默认面自己出错时不给按钮(再点还是同一个面)。 */
  readonly onFallback?: () => void;
  /** 自定义回退内容(默认面用占位)。 */
  readonly fallback?: ReactNode;
  readonly children?: ReactNode;
}

interface SurfaceBoundaryState {
  readonly failed: boolean;
  readonly detail?: string;
}

/**
 * 捕获发现面的渲染期异常。
 *
 * 用 class 而不是函数 + hook:错误边界是 React 唯一要求 class 的地方。回退只改本地
 * 选择,不写盘 —— 用户刷新后仍然会看到下游的面。
 */
class SurfaceBoundary extends Component<SurfaceBoundaryProps, SurfaceBoundaryState> {
  override state: SurfaceBoundaryState = { failed: false };

  static getDerivedStateFromError(error: unknown): SurfaceBoundaryState {
    return { failed: true, detail: error instanceof Error ? error.message : String(error) };
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const detail = this.state.detail === undefined ? '' : `(${this.state.detail})`;
    return createElement('div', { className: 'dsh-invest-home-discover-error', role: 'alert' },
      createElement('p', { className: 'dsh-invest-home-discover-error-text' },
        `发现面出错,已回退默认${detail}`),
      this.props.fallback ?? null,
      this.props.onFallback === undefined
        ? null
        : createElement('button', {
          type: 'button',
          className: 'dsh-invest-home-discover-error-action',
          onClick: () => {
            // 先清错误状态再换默认面:否则恢复后的替换面(若又被选中)还停在错误态。
            this.setState({ failed: false, detail: undefined });
            this.props.onFallback?.();
          },
        }, '使用默认发现面'));
  }
}

/** 一个席位条目的 priority(缺失 / 非数字按 0,与席位读取面同一套规则)。 */
function priorityOf(entry: unknown): number {
  const options = asRecord(asRecord(entry)?.['options']);
  const value = options?.['priority'];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * 在账本里找默认面:priority 恰好是 1000 的那些条目里 priority 最低的(就是它们
 * 自己),与 id 无关。
 *
 * 不能直接取 `readSurface` 的赢家:逃生口要在替换面赢着的时候仍然找到默认面。
 * @param entries - 发现面席位账本。
 * @returns 默认面;没有注册时 undefined。
 */
function readDefaultSurface<P>(entries: readonly unknown[]): HomeSurface<P> | undefined {
  return readSurface<P>(entries.filter((entry) => priorityOf(entry) === DEFAULT_DISCOVER_SURFACE_PRIORITY));
}

/** 从 URL 读逃生口参数(只在本次页面生命周期内有效)。 */
function forceDefaultFromUrl(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('dsh-invest-home') === 'default';
  } catch {
    return false;
  }
}

/** 占位里那句可断言的状态说明(每种状态都有字,不存在转圈到底)。 */
function layoutStatusText(layout: HomeLayoutState): string {
  if (layout.snapshot !== undefined) {
    return layout.status === 'unavailable'
      ? `布局同步不可用(revision ${layout.snapshot.revision})`
      : `布局已同步(revision ${layout.snapshot.revision})`;
  }
  return layout.status === 'unavailable' ? '布局同步不可用,显示占位' : '正在同步布局…';
}

/** 默认面的占位内容:首帧之前、布局失败、默认面自己抛错时都用它。 */
function placeholderOf(layout: HomeLayoutState): ReactElement {
  return createElement('div', { className: 'dsh-invest-home-discover-placeholder' },
    createElement('div', { className: 'dsh-invest-home-discover-placeholder-title' }, '默认卡片容器'),
    createElement('div', {
      className: 'dsh-invest-home-discover-placeholder-status',
      role: 'status',
    }, layoutStatusText(layout)));
}

/**
 * 发现面外壳。
 * @param props - 席位面、环境与打开动作。
 * @returns 选中的发现面,或可回退的默认占位。
 */
export function DiscoverShell(props: DiscoverShellProps): ReactElement {
  const { data, slots } = props;
  // 逃生口与边界回退都是**本地**选择:页面刷新后 URL 参数仍然生效,但按钮不写盘。
  const [urlDefault] = useState(() => forceDefaultFromUrl());
  const [overrideDefault, setOverrideDefault] = useState(false);

  const discoverEntries = useSlotEntries(slots, HOME_DISCOVER_SLOT);
  const cardEntries = useSlotEntries(slots, HOME_CARDS_SLOT);
  /*
   * `readComponents` 的投影不知道单卡 props(它服务于任意 list 席位);这里按
   * `HOME_CARDS_SLOT` 的注册契约收窄一次 —— 卡片组件都吃 `HomeCardProps`。
   */
  const components = useMemo(
    () => readComponents(cardEntries) as unknown as ReadonlyMap<string, ComponentType<HomeCardProps>>,
    [cardEntries],
  );
  const layout = useHomeLayout({ data, active: props.active });

  const winner = useMemo(() => readSurface<DiscoverSurfaceProps>(discoverEntries), [discoverEntries]);
  const defaultSurface = useMemo(
    () => readDefaultSurface<DiscoverSurfaceProps>(discoverEntries),
    [discoverEntries],
  );
  // 默认面按组件身份比对:readSurface 只给 { id, component },而默认面的身份是
  // priority 1000 的那一次注册;同一个组件不会在两个 priority 上各注册一次。
  const winnerIsDefault = winner !== undefined && defaultSurface !== undefined
    && winner.component === defaultSurface.component;

  const forced = urlDefault || overrideDefault;
  const showDefault = forced || winnerIsDefault;
  const surface = forced ? defaultSurface : winner;

  const surfaceProps: DiscoverSurfaceProps = {
    active: props.active,
    ...(props.locale === undefined ? {} : { locale: props.locale }),
    ...(props.sessionId === undefined ? {} : { sessionId: props.sessionId }),
    ...(props.workspace === undefined ? {} : { workspace: props.workspace }),
    data,
    openCardDetail: props.openCardDetail,
    openInstrument: props.openInstrument,
    openPage: props.openPage,
  };

  if (!showDefault && surface !== undefined) {
    return createElement('div', {
      className: 'dsh-invest-home-discover',
      'data-surface': surface.id === '' ? 'replacement' : surface.id,
      'data-layout-status': layout.status,
    }, createElement(SurfaceBoundary, {
      // 换了一个替换面就重开边界:旧面的异常状态不该困住新面。
      key: surface.id,
      onFallback: () => { setOverrideDefault(true); },
    }, createElement(surface.component, surfaceProps)));
  }

  /*
   * 默认面要等首帧快照:没有布局行就无从渲染卡片。首帧之前/失败之后都给一个
   * 带可断言文本的占位;替换面不会走到这里。
   */
  if (surface !== undefined && layout.snapshot !== undefined) {
    return createElement('div', {
      className: 'dsh-invest-home-discover',
      'data-surface': 'default',
      'data-layout-status': layout.status,
    }, createElement(SurfaceBoundary, {
      // 默认面(Task 15 的容器)抛错时回退到占位,而不是把整页带走。
      key: 'default',
      fallback: placeholderOf(layout),
    }, createElement(surface.component, {
      ...surfaceProps,
      config: layout.snapshot,
      components,
      onSaveLayout: layout.save,
      onResetLayout: layout.reset,
    })));
  }

  return createElement('div', {
    className: 'dsh-invest-home-discover',
    'data-surface': 'default',
    'data-layout-status': layout.status,
  }, placeholderOf(layout));
}
