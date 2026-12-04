/**
 * `pbc:social-financing` 的身份、参数与载荷契约（纯常量与类型）。
 *
 * 社会融资规模增量是**月频横截面**：一个月一行、12 个口径，没有标的与周期轴，
 * 所以走 dataset 而非 venue 的 history 面。
 *
 * 上游是人民银行官网「统计数据」栏目按月发布的 Excel 附件，判据见
 * `docs/superpowers/specs/2026-11-28-cn-macro-futures-misc-source-survey.md` §12。
 *
 * @module dsh-invest-provider-pbc/shared/datasets
 */

/** 社会融资规模增量（月度，亿元）。 */
export const SOCIAL_FINANCING_DATASET = 'pbc:social-financing';

/** 人民银行「统计数据」栏目首页；三级跳的第一跳就在这里。 */
export const PBC_STATS_INDEX = 'https://www.pbc.gov.cn/diaochatongjisi/116219/116319/index.html';

/** 人民银行站点根。页面里的链接都是根相对路径。 */
export const PBC_BASE = 'https://www.pbc.gov.cn';

/** 出站 UA。 */
export const USER_AGENT = 'dsh-invest-provider-pbc/0.1 (+https://github.com/LinXueyuanStdio/dsh-invest)';

/**
 * 本端点支持的最早年份。
 *
 * 2020 及更早是旧版式：表头与项目名合并在同一个单元格（`项目\nItems\n月份 Month`），
 * 数据行从合并单元格下一行开始，工作簿底部还附「表1：2017 年以来各月…」历史区。
 * 现行版式（表头单独一行、数据从「月份」行往下 3 行开始）从 2021 年起。
 */
export const FIRST_SUPPORTED_YEAR = 2021;

/** 月频数据一天最多发布一次；6 小时足够，也避免反复走三级跳。 */
export const MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** 读缓存比轮询下限再宽一点：同一年的表在一个工作日内不会变。 */
export const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

/** 一行：某个月的社会融资规模增量及其 11 个分项，单位均为亿元。 */
export interface SocialFinancingRow {
  /** `YYYY-MM`。 */
  readonly month: string;
  /** 社会融资规模增量（合计）。 */
  readonly total: number;
  /** 人民币贷款。 */
  readonly rmbLoans: number;
  /** 外币贷款（折合人民币）。 */
  readonly fxLoans: number;
  /** 委托贷款。 */
  readonly entrustedLoans: number;
  /** 信托贷款。 */
  readonly trustLoans: number;
  /** 未贴现银行承兑汇票。 */
  readonly undiscountedAcceptance: number;
  /** 企业债券。 */
  readonly corporateBonds: number;
  /** 政府债券。 */
  readonly governmentBonds: number;
  /** 非金融企业境内股票融资。 */
  readonly equityFinancing: number;
  /** 存款类金融机构资产支持证券。 */
  readonly absByDepository: number;
  /** 贷款核销。 */
  readonly loansWrittenOff: number;
}

/** 某一年已发布月份的社会融资规模增量。 */
export interface SocialFinancingPayload {
  /** 解析出的年份（缺省参数时是官网最近一年）。 */
  readonly year: number;
  /** 按月份升序；未发布月份已被丢掉。 */
  readonly rows: readonly SocialFinancingRow[];
}
