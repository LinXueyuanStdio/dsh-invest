/**
 * 腾讯源的身份与出厂参数。
 *
 * 这些字符串同时出现在三处:注册表 id、`/data/:venue/bars` 的 venue、
 * 图表标的 `TENCENT.HOST` 的前半段。只留一份字面量。
 *
 * @module dsh-invest-provider-tencent-finance/shared/descriptor
 */

/** 注册表 / venue id。不能带连字符:Vela 的 provider 段只认 `[A-Za-z0-9_.]`。 */
export const SOURCE_ID = 'tencent';

/** 设置页显示名(双语)。 */
export const SOURCE_LABEL = { zh: '腾讯行情', en: 'Tencent Finance' } as const;

/** 一句话说明(设置页的插件数据源列表读它)。 */
export const SOURCE_DESCRIPTION = {
  zh: '腾讯 A 股 / 指数公开 K 线(前复权)',
  en: 'Tencent A-share / index public K-lines (forward-adjusted)',
} as const;

/**
 * 两个端点共用的 origin。
 *
 * 不用 `web.ifzq.gtimg.cn`:它的 `mkline` 实测 301 到 `web3.ifzq.gtimg.cn`,
 * 而后者在当前网络 TLS 握手失败。`ifzq.gtimg.cn` 对 `fqkline` 与 `mkline` 都是 200。
 */
export const BASE_URL = 'https://ifzq.gtimg.cn';

/**
 * 支持的 Vela 周期。
 *
 * 腾讯只有 `m1/m5/m15/m30/m60` 与 `day/week/month` —— **没有 4 小时**。
 * 写进来会让周期选择器出现一个点了就报错的档位。
 */
export const TIMEFRAMES = ['1', '5', '15', '30', '60', 'D', 'W', 'M'] as const;

/** 单次请求的根数上限:腾讯一次最多给约 320 根。 */
export const MAX_LIMIT = 320;
