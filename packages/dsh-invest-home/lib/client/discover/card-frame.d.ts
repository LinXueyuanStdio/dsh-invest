/**
 * 卡片外框:标题、状态点、缓存/实时状态、拖拽把手与「整卡点击」。
 *
 * 卡片组件只画 body(见 `HomeCardProps`);外框负责所有交互与可达性,这样每张卡
 * 打开详情的入口、状态点与键盘行为只有一份实现。
 *
 * 三个细节是刻意的:
 *
 *  · 标题是**按钮**(可打开时),不是标题里再塞按钮 —— 嵌套按钮在 HTML 里非法,
 *    读屏器也会把它读成两个控件;不可打开时退回 `<h3>`。
 *  · 整卡点击靠事件冒泡,但内部的可交互元素一律不触发打开:既包括原生控件
 *    (`button` / `a` / `input` / `select` / `textarea`)与 `role="button"`,也包括
 *    显式的 `[data-card-interactive]`。卡片作者给「看起来不是控件、但有自己动作」
 *    的元素(例如可点的行、标签)加上这个属性即可;否则点一下行内动作会同时打开
 *    详情。
 *  · **加载中也要把 body 挂上。** 数据在 300ms 防抖 + WS 往返之后才到,但卡片组件
 *    (以及它的错误态、标记属性)不能因此消失;「先有卡片、再等数据」比「数据到了
 *    才长出卡片」稳定,详情栈与 e2e 都依赖这一点。状态由头部章说明,body 自己画
 *    它的加载态。
 *
 * @module dsh-invest-home/client/discover/card-frame
 */
import { type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode } from 'react';
import type { HomeCardData, HomeCardView } from '../../shared/cards.js';
/** 卡片外框 props。 */
export interface CardFrameProps {
    /** 布局视图(标题/可用性/跨度)。 */
    readonly card: HomeCardView;
    /** 这张卡有没有可打开的详情;为假时标题不是按钮,整卡点击也不响应。 */
    readonly openable: boolean;
    onOpen(): void;
    /** 把手按下;拖拽实现由容器注入(Task 16)。 */
    onDragStart?(event: ReactPointerEvent<HTMLElement>): void;
    /** 把手的键盘激活:回车/空格打开「自定义首页」(拖拽不要求键盘等价物)。 */
    onHandleActivate?(): void;
    /** 卡片 body(经 createElement 的 children 参数传入,所以可选)。 */
    readonly children?: ReactNode;
    /** 标题语言;缺省中文(外框拿不到翻译函数,语言由容器给)。 */
    readonly locale?: string;
    /** 数据五态;缺席时按「没有数据面」画(旧宿主/测试)。 */
    readonly data?: HomeCardData;
}
/**
 * 卡片外框。
 * @param props - 卡片视图、打开回调与 body。
 * @returns 一张可点击、可拖动的卡片。
 */
export declare function CardFrame(props: CardFrameProps): ReactElement;
