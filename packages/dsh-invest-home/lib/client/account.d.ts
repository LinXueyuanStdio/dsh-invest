/**
 * 登录协议:**下游插件提供账号状态与登录表单,首页只提供头像与弹层**。
 *
 * 为什么不是「再开一个席位」:头像/搜索/消息这一行属于首页的版式,把整颗头像交给
 * 下游会让每个 provider 重画一遍外观、也拿不到统一的可达性;反过来把**登录态与
 * 表单**交给下游,首页就不必认识任何一家站点。`AuthPanel` 是唯一被让渡的界面。
 *
 * 一条纪律:**每次读取都必须落到一个可断言的文本**。`status` 只有四种,渲染端为
 * 每一种都写了文案(见 `home-page.tsx`),不存在「转圈到底」。
 *
 * @module dsh-invest-home/client/account
 */
import type { ComponentType } from 'react';
/** 已登录用户的展示信息(字段都来自提供方,首页不猜)。 */
export interface InvestHomeUser {
    readonly id: string;
    readonly name: string;
    readonly handle?: string;
    readonly avatarUrl?: string;
}
/**
 * 登录态。
 *
 *  · `loading`    —— 正在问提供方;
 *  · `anonymous`  —— 问到了,没有登录;
 *  · `authenticated` —— `user` 必然存在;
 *  · `unavailable` —— 提供方报了错 / 形状不符,`detail` 说原因。
 */
export type InvestHomeAccountStatus = 'loading' | 'anonymous' | 'authenticated' | 'unavailable';
/** 一次登录态快照。对象引用要稳定(渲染端用 `useSyncExternalStore`)。 */
export interface InvestHomeAccountSnapshot {
    readonly status: InvestHomeAccountStatus;
    readonly user?: InvestHomeUser;
    /** 一句可断言的状态说明(登录失败原因 / 不可用原因)。 */
    readonly detail?: string;
}
/**
 * 登录面板收到的环境。
 *
 * 刻意**不**传首页的 `t`:首页的字典只属于首页,提供商要用自己的命名空间
 * (`ctx.locale.bind(...)`)才能让「邮箱/密码/登录」跟随语言。这里只传环境。
 */
export interface InvestHomeAccountProps {
    readonly locale?: string;
    readonly sessionId?: string;
    readonly workspace?: string;
    /** 登录成功后调用它关掉首页的账号弹层。 */
    readonly onSignedIn: () => void;
}
/** 一个登录协议。 */
export interface InvestHomeAccountProtocol {
    /** 稳定 id(诊断用;重复注册会被拒绝)。 */
    readonly id: string;
    /** 排序,小的先赢;平手保持注册顺序。 */
    readonly order?: number;
    /** 提供方名字(弹层标题与诊断用)。写成函数才会跟随语言。 */
    label(): string;
    getSnapshot(): InvestHomeAccountSnapshot;
    subscribe(listener: () => void): () => void;
    /**
     * 未登录时弹层里的**认证界面**(登录与注册都由它负责);缺席时首页只说
     * 「这个登录方式没有提供表单」。
     *
     * 模式切换留在提供方:有的站点只有登录、有的还有 OAuth/验证码,首页不该被迫
     * 认识这些差别。
     */
    readonly AuthPanel?: ComponentType<InvestHomeAccountProps>;
    /** 已登录时菜单里的退出。 */
    signOut?(): void | Promise<void>;
    /** 状态卡在 `unavailable` 时的重试入口(缺席时界面只给说明)。 */
    refresh?(): void;
}
/** `ctx.investHome` 服务面:首页对外提供的唯一注册面。 */
export interface InvestHomeRegistry {
    /**
     * 注册一个登录协议。
     * @param protocol - 协议。
     * @returns 幂等 disposer(只撤自己那一项)。
     */
    registerAccount(protocol: InvestHomeAccountProtocol): () => void;
    /** 当前生效的协议(按 order 升序的第一项);没有时为 undefined。 */
    account(): InvestHomeAccountProtocol | undefined;
    /** 全部协议(按 order 升序)。 */
    accounts(): readonly InvestHomeAccountProtocol[];
    /**
     * 提名首页的**初始 tab**。
     *
     * 首页不认识任何具体 tab,所以“默认落在哪一个”由提供方决定;id 不存在时首页
     * 退回第一个 tab。返回 disposer,只撤自己那一次提名。
     */
    setDefaultTab(id: string): () => void;
    /** 当前提名的初始 tab id(没有时 undefined)。 */
    defaultTab(): string | undefined;
    /** 订阅注册表变化。 */
    subscribe(listener: () => void): () => void;
}
/**
 * 造一个登录协议注册表。
 * @param warn - 诊断出口(订阅者抛错时用)。
 * @returns 注册表。
 */
export declare function createInvestHomeRegistry(warn?: (message: string) => void): InvestHomeRegistry;
/**
 * 安全地读一次快照:形状不符时归成 `unavailable`,而不是让渲染期抛错。
 * @param protocol - 协议。
 * @returns 归一后的快照。
 */
export declare function readAccountSnapshot(protocol: InvestHomeAccountProtocol | undefined): InvestHomeAccountSnapshot;
/**
 * 订阅协议的变化(协议缺席或 subscribe 抛错时退化为「不订阅」)。
 * @param protocol - 协议。
 * @param listener - 回调。
 * @returns 取消订阅。
 */
export declare function subscribeAccount(protocol: InvestHomeAccountProtocol | undefined, listener: () => void): () => void;
/** 协议在弹层标题里显示的名字(函数抛错时退回 id)。 */
export declare function accountLabel(protocol: InvestHomeAccountProtocol): string;
