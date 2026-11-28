/**
 * 热榜特有的两个常量(卡片本身走发现页同一套 `HomeCardProps`)。
 *
 * @module dsh-invest-home/shared/hotboard
 */

/** 「查看更多」压进的页面栈 kind;宿主的卡片 target 与客户端注册共用这一份。 */
export const HOT_RANK_PAGE_KIND = 'home:hot';

/** 整页榜单的入口参数。 */
export interface HotRankPageParams {
  /** 最多画几行;缺省 50(dataset 上限之内)。 */
  readonly limit?: number;
}
