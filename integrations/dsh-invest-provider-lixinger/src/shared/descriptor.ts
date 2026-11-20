/**
 * 理杏仁的纯数据描述：包名、端点、凭据引用名、展示文案。
 *
 * shared 里不许出现 `ctx`、不发请求、不读环境变量 —— 它同时被打包进 host 产物与
 * 测试，只放能在两边安全共用的字面量。
 *
 * @module dsh-invest-provider-lixinger/shared/descriptor
 */

import type { LocalizedText } from 'dsh-invest';

/** 包名（宿主 loader 诊断、provider 归属都用它）。 */
export const PLUGIN_NAME = 'dsh-invest-provider-lixinger';

/** 展示名。 */
export const SOURCE_LABEL: LocalizedText = { zh: '理杏仁', en: 'Lixinger' };

/** 开放 API 的源站。 */
export const API_ORIGIN = 'https://open.lixinger.com';

/** 指数 → 跟踪基金的反向表。 */
export const TRACKING_FUND_PATH = '/api/cn/index/tracking-fund';

/** 指数估值与历史分位。 */
export const INDEX_FUNDAMENTAL_PATH = '/api/cn/index/fundamental';

/** 指数成分名单（`date: latest`）。 */
export const INDEX_CONSTITUENTS_PATH = '/api/cn/index/constituents';

/** 个股基础信息；只用来查 `fsTableType`，决定下面那个端点走哪一支。 */
export const COMPANY_INFO_PATH = '/api/cn/company';

/**
 * 个股估值；后面还要拼 `/<fsTableType>`（`non_financial` / `bank` / …）。
 *
 * 上游按财报类型拆成多个端点，指标名相同但分母的会计口径不同 —— 用错一支不会报错，
 * 只会把银行股的 PE 算成非金融口径。
 */
export const COMPANY_FUNDAMENTAL_PATH = '/api/cn/company/fundamental';

/** 财务报表；同样要拼 `/<fsTableType>`，而且不同口径支持的指标不同。 */
export const COMPANY_FS_PATH = '/api/cn/company/fs';

/** 公募基金基础信息。 */
export const FUND_PATH = '/api/cn/fund';

/** 公募基金净值。 */
export const FUND_NET_VALUE_PATH = '/api/cn/fund/net-value';

/**
 * 凭据引用名。
 *
 * 它同时是官方凭据域的引用名与启动环境变量名 —— 两个名字必须一致，否则
 * 「只导出了环境变量的部署」在界面里会显示未配置，而请求其实是通的。
 */
export const TOKEN_REF = 'LIXINGER_TOKEN';
