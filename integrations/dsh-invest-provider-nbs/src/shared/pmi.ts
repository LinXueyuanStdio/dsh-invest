/**
 * `nbs:pmi` 的身份、上游地址与载荷契约（纯常量与类型）。
 *
 * 采购经理指数是**月频横截面**：一个月一组指数，没有标的与周期轴，所以走 dataset
 * 而不是 venue。上游只有「数据发布」栏目里的 HTML 文章，没有 API。
 *
 * @module dsh-invest-provider-nbs/shared/pmi
 */

/** 最新一期中国采购经理指数。 */
export const PMI_DATASET = 'nbs:pmi';

/** 上游主机。 */
export const NBS_BASE = 'https://www.stats.gov.cn';

/** 「数据发布」列表页。第一页只留最近 8 条。 */
export const NBS_RELEASES_URL = `${NBS_BASE}/sj/zxfb/`;

/**
 * 列表第二页（15 条，覆盖约三周）。
 *
 * 第一页只有 8 条，月中会把上月底发布的 PMI 挤出去；两页足以跨过一个月。
 */
export const NBS_RELEASES_PAGE2_URL = `${NBS_BASE}/sj/zxfb/index_1.html`;

/** 出站 UA。 */
export const USER_AGENT = 'dsh-invest-provider-nbs/0.1 (+https://github.com/LinXueyuanStdio/dsh-invest)';

/** 月度数据一天至多更新一次；6 小时下限。 */
export const MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** 列表页与文章页一个月才变一次；缓存一天，避免反复拉 70 KB + 400 KB 的 HTML。 */
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/** 列表条目的判据：标题里有「采购经理指数」。 */
export const PMI_TITLE_KEYWORD = '采购经理指数';

/** 最新一期 PMI 载荷。 */
export interface PmiPayload {
  /** 统计的是哪个月 `YYYY-MM`（发布月通常是次月或当月底）。 */
  readonly period: string;
  /** 制造业采购经理指数（%）。 */
  readonly manufacturing: number;
  /** 非制造业商务活动指数（%）。 */
  readonly nonManufacturing: number;
  /** 综合 PMI 产出指数（%）。 */
  readonly composite: number;
  /** 大型企业 PMI（%）；分档措辞解析不到时是 null，不编。 */
  readonly large: number | null;
  /** 中型企业 PMI（%）。 */
  readonly medium: number | null;
  /** 小型企业 PMI（%）。 */
  readonly small: number | null;
  /** 文章地址，界面标注来源用。 */
  readonly sourceUrl: string;
}
