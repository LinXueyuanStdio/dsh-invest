/**
 * 发现面外壳:选出一个发现面、兜住它、把布局与打开动作交给它。
 *
 * 三层责任,刻意不混:
 *
 *  1. **席位选择** —— 读 `dsh-invest-home.discover` 账本,priority 最低的一条生效
 *     (默认面 1000,下游 0);替换面卸载后自动回落默认面。
 *  2. **布局控制面** —— 快照由 {@link useHomeLayout} 内部订阅,不经过 prop;默认面
 *     拿到 `config`,替换面也可以自己用 `data` 订阅自己要的数据。
 *  3. **逃生口** —— `?dsh-invest-home=default` 与本地 `SurfaceBoundary` 都只改本地
 *     选择,不写盘;`使用默认发现面` 之后恢复默认面。
 *
 * 默认面用**无 id** 的注册来标记(宿主的 single 席位允许没有 id)。下游替换面必须
 * 带 id:无 id 的条目与默认面无法区分,会被当成默认面拿 `config`/`components`。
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
import type { HomeLayoutSnapshot } from '../../host/registry.ts';
import { HOME_CARDS_SLOT, HOME_DISCOVER_SLOT } from '../constants.ts';
import { asRecord } from '../services.ts';
import { readComponents, readSurface, useSlotEntries, type HomeSurface } from '../slots.ts';
import type { SlotsLike } from '../types.ts';
import { useHomeLayout, type HomeLayoutState } from './use-layout.ts';

/**
 * 默认发现面的兜底优先级。
 *
 * 比下游的 `0` 高:任何人都能用更低的 priority 整页替换;卸载后自动回到这里。
 */
export const DEFAULT_DISCOVER_SURFACE_PRIORITY = 1000;

/**
 * 一个发现面收到的环境。
 *
 * `config` / `components` 只对**默认面**有值:替换面是整页实现,自己决定版式与要
 * 订阅什么;默认卡片容器才需要布局行与单卡组件账本。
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
}

/** 发现面外壳的 props(快照由内部 hook 取,不从外部注入)。 */
export interface DiscoverShellProps extends Omit<DiscoverSurfaceProps, 'config' | 'components'> {
  /** 席位面;缺席时只剩默认占位。 */
  readonly slots?: SlotsLike;
}

/** 发现面出错时的本地回退。 */
interface SurfaceBoundaryProps {
  readonly onFallback: () => void;
  readonly children?: ReactNode;
}

interface SurfaceBoundaryState {
  readonly failed: boolean;
  readonly detail?: string;
}

/**
 * 捕获替换面的渲染期异常。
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
      createElement('button', {
        type: 'button',
        className: 'dsh-invest-home-discover-error-action',
        onClick: () => {
          // 先清错误状态再换默认面:否则恢复后的替换面(若又被选中)还停在错误态。
          this.setState({ failed: false, detail: undefined });
          this.props.onFallback();
        },
      }, '使用默认发现面'));
  }
}

/** 这条席位条目是不是「默认面」的注册(无 id 也无 key)。 */
function isIdlessEntry(entry: unknown): boolean {
  const options = asRecord(asRecord(entry)?.['options']);
  if (options === null) return false;
  const id = options['id'];
  const key = options['key'];
  return !(typeof id === 'string' && id !== '') && !(typeof key === 'string' && key !== '');
}

/**
 * 在账本里找默认面。
 *
 * 不能直接取 `readSurface` 的赢家:逃生口要在替换面赢着的时候仍然找到默认面。
 * @param entries - 发现面席位账本。
 * @returns 默认面;没有注册时 undefined。
 */
function readDefaultSurface<P>(entries: readonly unknown[]): HomeSurface<P> | undefined {
  return readSurface<P>(entries.filter(isIdlessEntry));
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

  const forced = urlDefault || overrideDefault;
  const surface = forced ? defaultSurface : winner;
  // id 为空的条目就是默认面(见文件头);替换面必须带 id。
  const isDefault = surface === undefined || surface.id === '';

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

  if (!isDefault && surface !== undefined) {
    return createElement('div', {
      className: 'dsh-invest-home-discover',
      'data-surface': surface.id,
      'data-layout-status': layout.status,
    }, createElement(SurfaceBoundary, {
      // 换了一个替换面就重开边界:旧面的异常状态不该困住新面。
      key: surface.id,
      onFallback: () => { setOverrideDefault(true); },
    }, createElement(surface.component, surfaceProps)));
  }

  /*
   * 默认面要等首帧快照:没有布局行就无从渲染卡片。首帧之前/失败之后都给一个
   * 带可断言文本的占位,Task 15 再把默认面换成 masonry 容器。
   */
  if (surface !== undefined && layout.snapshot !== undefined) {
    return createElement('div', {
      className: 'dsh-invest-home-discover',
      'data-surface': 'default',
      'data-layout-status': layout.status,
    }, createElement(surface.component, {
      ...surfaceProps,
      config: layout.snapshot,
      components,
    }));
  }

  return createElement('div', {
    className: 'dsh-invest-home-discover dsh-invest-home-discover-placeholder',
    'data-surface': 'default',
    'data-layout-status': layout.status,
  },
  createElement('div', { className: 'dsh-invest-home-discover-placeholder-title' }, '默认卡片容器'),
  createElement('div', {
    className: 'dsh-invest-home-discover-placeholder-status',
    role: 'status',
  }, layoutStatusText(layout)));
}
