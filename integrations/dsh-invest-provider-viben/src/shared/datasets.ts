/**
 * `viben:today`(今天炒什么)的 dataset 身份、参数与载荷契约(纯常量与类型)。
 *
 * id 就是首页期望目录里的卡片 id:host 注册成 dataset、浏览器半按同一个 id 订阅,
 * 卡片组件再按它注册到席位 —— 三处写错一个字的表现都是「卡片一直等数据」,
 * 所以字面量只留在这里一份。
 *
 * 载荷是**卡片与 provider 之间的稳定契约**,不是 Viben 的原始响应:上游的
 * `moment`/`author` 嵌套、`like_count` 这类字段名都关在 `host/viben.ts` 的投影里,
 * 卡片只认下面这份形状。
 *
 * @module dsh-invest-provider-viben/shared/datasets
 */

import type { HomeOpenTarget } from 'dsh-invest-home/client/service';

/** 今天炒什么(社区动态流)。 */
export const TODAY_DATASET = 'viben:today';

/** 最少一行;更小的 `limit` 夹到这里。 */
export const TODAY_LIMIT_MIN = 1;

/** 最多 100 行:再多的社区动态在详情里也读不完。 */
export const TODAY_LIMIT_MAX = 100;

/** 缺省行数(与首页期望目录里写的参数一致)。 */
export const TODAY_DEFAULT_LIMIT = 20;

/**
 * 上游单页上限。
 *
 * Viben 的 `/api/moments/feed` 一页最多 50 条(与 host 路由的 `limitOf` 同一条判据);
 * 要更多只能翻游标,而卡片不需要翻页 —— 所以夹到 50 而不是把 100 原样发过去。
 */
export const TODAY_FEED_PAGE_MAX = 50;

/** 轮询下限:社区动态按分钟级刷新就够,没必要跟着行情走 5s 地板。 */
export const TODAY_MIN_INTERVAL_MS = 60_000;

/** 读缓存 TTL;与轮询下限一致,同一分钟内的多张卡只打一次上游。 */
export const TODAY_CACHE_TTL_MS = 60_000;

/**
 * 一条社区动态。
 *
 * Viben 的动态**没有独立标题**:`title` 是正文第一行,`summary` 是其余行(有才出现)。
 * `tickers` 只收话题标签里长得像 A 股代码的 6 位数字 —— 卡片据此给可点的代码 chip,
 * 普通话题(`BTC` / `risk` 这类)不进载荷。
 *
 * `heat` 是点赞数:上游没有综合热度,不拿评论/转发自己加权成一个新指标。
 */
export interface TodayRow {
  readonly id: string;
  /** 正文第一行(没有正文时退到附件标题)。 */
  readonly title: string;
  /** 正文其余行;单行动态不出现。 */
  readonly summary?: string;
  /** 话题标签里的 6 位 A 股代码(至多 6 个,来自上游 `topics`)。 */
  readonly tickers?: readonly string[];
  /** 与 `tickers` 同序的结构化打开目标；点 chip 时不再从代码恢复。 */
  readonly tickerTargets?: readonly HomeOpenTarget[];
  /** 作者显示名。 */
  readonly author?: string;
  /** 点赞数;上游为 0 时不出现(不把「没人赞」画成「热度 0」)。 */
  readonly heat?: number;
  /** ISO 时间串;界面自己本地化。 */
  readonly createdAt?: string;
  /** 原始动态的绝对地址(带上配置的 `baseUrl`)。 */
  readonly href?: string;
}

/** `viben:today` 的载荷。空流是 `{ rows: [] }`,不是错误。 */
export interface TodayPayload {
  readonly rows: readonly TodayRow[];
}
