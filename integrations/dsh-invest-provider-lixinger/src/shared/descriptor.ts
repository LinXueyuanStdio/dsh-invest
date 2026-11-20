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

/**
 * 凭据引用名。
 *
 * 它同时是官方凭据域的引用名与启动环境变量名 —— 两个名字必须一致，否则
 * 「只导出了环境变量的部署」在界面里会显示未配置，而请求其实是通的。
 */
export const TOKEN_REF = 'LIXINGER_TOKEN';
