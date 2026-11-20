/**
 * 发现面外壳:选出一个发现面、兜住它、把布局与打开动作交给它,并管着详情栈。
 *
 * 四层责任,刻意不混:
 *
 *  1. **席位选择** —— 读 `dsh-invest-home.discover` 账本,priority 最低的一条生效。
 *  2. **布局控制面** —— 快照由 {@link useHomeLayout} 内部订阅,不经过 prop;默认面
 *     拿到 `config`,替换面也可以自己用 `data` 订阅自己要的数据。
 *  3. **详情栈** —— 卡片 id 的 push/pop;详情组件按 id 从
 *     `dsh-invest-home.card-details` 取(priority 最低),没有组件时按卡片的
 *     `target` 回退到标的详情/一级页。栈归外壳而不是发现面:替换面也调同一个
 *     `openCardDetail`,行为不该随版式换。
 *  4. **逃生口** —— `?dsh-invest-home=default` 与本地 `SurfaceBoundary` 都只改本地
 *     选择,不写盘。
 *
 * ## 默认面怎么认
 *
 * **按 priority 认,不按 id 认**:single 席位本来就可以没有 id,拿「无 id」当默认面
 * 会把一个无 id 的下游替换面误认成默认面。默认面是 priority 1000 的条目
 * ({@link DEFAULT_DISCOVER_SURFACE_PRIORITY}),priority 更低的条目一律是替换面
 * (可以带 id 也可以不带)。`?default` 与错误回退都按这个优先级找回默认面。
 *
 * ## 详情打开时发现面仍在,但 `active: false`
 *
 * 发现面不卸载(标题按钮、拖拽状态都留着,pop 后焦点才能回到原处),但会收到
 * `active: false` —— 卡片据此释放自己的 dataset 订阅。滚动位置在 push 前记录、
 * pop 后在 `useLayoutEffect` 里写回;焦点回到打开它的卡片标题。同一时间外壳为
 * 栈顶详情保持一份 `useCardData` demand,所以详情拿到的是同一份数据视图。
 *
 * @module dsh-invest-home/client/discover/shell
 */
import { type ComponentType, type ReactElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { HomeCardProps } from '../../shared/cards.ts';
import type { InvestPagesApi } from 'dsh-invest/client/service';
import type { HomeLayoutPatch, HomeLayoutSnapshot } from '../../host/registry.ts';
import type { SlotsLike } from '../types.ts';
/**
 * 默认发现面的兜底优先级,同时是**默认面的身份标记**。
 *
 * 比下游的 `0` 高:任何人都能用更低的 priority 整页替换;卸载后自动回到这里。
 * 默认面带不带 id 都不影响识别 —— 识别只看这个数。
 */
export declare const DEFAULT_DISCOVER_SURFACE_PRIORITY = 1000;
/**
 * 一个发现面收到的环境。
 *
 * **默认面**(priority 1000)额外收 `config` / `components`:它是卡片容器,需要布局
 * 行与单卡组件账本。**替换面**(priority 更低)是整页实现,自己决定版式与要订阅
 * 什么,不收这两项 —— 即使它没有 id 也一样。
 */
export interface DiscoverSurfaceProps {
    /**
     * 内容区是否活跃:发现 tab 不是当前 tab、或详情栈开着时为 false。为假时发现面
     * 必须停掉自己的订阅/动画(详情的数据 demand 由外壳自己保持)。
     */
    readonly active: boolean;
    /** 宿主语言;本地化日期/数字时用,不要读 `navigator`。 */
    readonly locale?: string;
    readonly sessionId?: string;
    readonly workspace?: string;
    /** 浏览器数据面(只有 WS 推送,没有一次性读取)。 */
    readonly data: InvestDataApi;
    /**
     * push 卡片详情。有详情组件时进栈;没有时按 `target` 回退到标的详情/一级页;
     * 两者都没有时返回 false(调用方据此不把标题画成按钮)。
     */
    openCardDetail(cardId: string): boolean;
    /** 打开标的详情;没有标的详情服务时返回 false。 */
    openInstrument(instrumentId: string, template?: string): boolean;
    /** 切到一级导航页;没有导航壳时返回 false。 */
    openPage(pageId: string): boolean;
    /** 当前布局(只有默认面收)。 */
    readonly config?: HomeLayoutSnapshot;
    /** 单卡组件账本,按卡 id 取(只有默认面收)。 */
    readonly components?: ReadonlyMap<string, ComponentType<HomeCardProps>>;
    /**
     * 当前注册了详情组件的卡 id。
     *
     * `target.kind === 'detail'` 只是声明;默认容器据此决定标题是按钮还是 `<h3>`,
     * 避免「标题可点但 openCardDetail 返回 false」。替换面可以忽略。
     */
    readonly detailIds?: ReadonlySet<string>;
    /** 布局写入口(只有默认面收):弹窗保存与拖拽排序共用同一条 PUT。 */
    readonly onSaveLayout?: (patch: HomeLayoutPatch) => Promise<HomeLayoutSnapshot>;
    /** 恢复默认(只有默认面收):`POST /reset`。 */
    readonly onResetLayout?: (baseRevision?: number) => Promise<HomeLayoutSnapshot>;
    /** 默认卡片容器是否在末尾画 7×24 信息流。 */
    readonly showFeed?: boolean;
}
/** 发现面外壳的 props(快照由内部 hook 取,详情栈也归外壳,都不从外部注入)。 */
export interface DiscoverShellProps extends Omit<DiscoverSurfaceProps, 'config' | 'components' | 'openCardDetail'> {
    /** 席位面;缺席时只剩默认占位。 */
    readonly slots?: SlotsLike;
    /** 宿主页面栈；缺席时详情按 target 回退（老核心）。 */
    readonly pages?: InvestPagesApi;
}
/**
 * 发现面外壳。
 * @param props - 席位面、环境与打开动作。
 * @returns 选中的发现面(详情打开时换成栈顶),或可回退的默认占位。
 */
export declare function DiscoverShell(props: DiscoverShellProps): ReactElement;
