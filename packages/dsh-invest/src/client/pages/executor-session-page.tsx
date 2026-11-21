/**
 * Executor Session 整页（宿主页面栈，D-18）。
 *
 * 策略 tab 的列表与策略详情仍是底页内的局部视图；点 Executor Session 时把这一页
 * 压进核心的页面栈，和行情卡打开标的详情同一条路：整页覆盖、Esc/返回键退栈、
 * 底页保留列表/策略详情与滚动位置。
 *
 * 页面**没有第二层 Header**：返回键放进执行会话自己的标题行（`SessionHeader`），
 * 工作区的面包屑、策略/会话菜单与待处理徽标都属于底页，不带到整页上来。
 *
 * @module dsh-invest/client/pages/executor-session-page
 */

import { createElement, type ReactElement } from 'react';
import type { PageRenderProps } from '../invest/pages.ts';
import type { TradingApi } from '../trading-api.ts';
import { ExecutorSessionWorkspace } from '../components/session-workspace.tsx';
import { ExecutorSessionPage } from '../executor-session-page.tsx';

/** 页面 kind（`pages.register` / `pages.open` 的同一个值）。 */
export const EXECUTOR_SESSION_PAGE = 'executor-session';

/** `executor-session` 页的入口参数。 */
export interface ExecutorSessionPageParams {
  readonly executorSessionId: string;
  /** 会话名字；页面栈的 `title` 与失败提示用，正文标题仍由 surface 自己画。 */
  readonly name?: string;
  /** 测试/单独挂载时的客户端；缺省取页面壳上的 `trading`。 */
  readonly api?: TradingApi;
}

/**
 * Executor Session 整页。
 * @param props - 页面栈的渲染入参；`params` 见 {@link ExecutorSessionPageParams}。
 * @returns 执行会话正文；返回键由 surface 标题行画。
 */
export function ExecutorSessionPageView({ params, back, t, locale }: PageRenderProps<ExecutorSessionPageParams>): ReactElement {
  const api = params.api;
  return createElement(ExecutorSessionPage, {
    executorSessionId: params.executorSessionId,
    onBack: back,
    t,
    /*
     * 迁移后的读取接口不可用（旧 host 的同版本路由、或 executor 服务没起）时，
     * 退回原来那条工作区详情：至少不让整页只剩错误与重试。底页的局部视图也
     * 走同一条 fallback，所以两条路径看到的是同一份旧界面。
     */
    fallback: createElement(ExecutorSessionWorkspace, {
      t,
      executorSessionId: params.executorSessionId,
      ...(api === undefined ? {} : { api }),
      ...(locale === undefined ? {} : { locale }),
    }),
  });
}

/** 页面注册 / 压栈用的标题：名字缺省时退回 id，不让页面栈显示空标题。 */
export function executorSessionPageTitle(params: ExecutorSessionPageParams): string {
  return params.name ?? params.executorSessionId;
}
