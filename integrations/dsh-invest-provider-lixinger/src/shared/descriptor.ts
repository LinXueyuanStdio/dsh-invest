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

/** 个股数据覆盖的三个市场；也是端点路径里的那一段。 */
export type LixingerArea = 'cn' | 'hk' | 'us';

/**
 * 一个市场的三个公司端点。
 *
 * 上游按地区把同一套面拆成 `/api/cn/...`、`/api/hk/...`、`/api/us/...`；
 * 财报类型（`fsTableType`）的取值与端点拼法在三个地区一致，但**支持的具体指标
 * 不完全一致**（境外没有 `y.ps.wroe.t`），所以指标集合按地区拼。
 */
export const AREA_PATHS: Readonly<Record<LixingerArea, {
  readonly info: string;
  readonly fundamental: string;
  readonly fs: string;
}>> = {
  cn: {
    info: '/api/cn/company',
    fundamental: '/api/cn/company/fundamental',
    fs: '/api/cn/company/fs',
  },
  hk: {
    info: '/api/hk/company',
    fundamental: '/api/hk/company/fundamental',
    fs: '/api/hk/company/fs',
  },
  us: {
    info: '/api/us/company',
    fundamental: '/api/us/company/fundamental',
    fs: '/api/us/company/fs',
  },
};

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
