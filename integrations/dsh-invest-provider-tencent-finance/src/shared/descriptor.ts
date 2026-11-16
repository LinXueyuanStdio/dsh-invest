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
 * 日/周/月 K 线(`fqkline/get`)的 origin。
 *
 * 2026-11-16 实测:`ifzq.gtimg.cn` 的 `fqkline` 被腾讯 WAF 挡成 501(浏览器 UA、
 * Referer、完整头都不放行),同一份请求在 `web.ifzq.gtimg.cn` 仍是 200。此前
 * 「两个端点共用 ifzq」的口径因此作废 —— 日线必须走这个主机。
 */
export const DAILY_BASE_URL = 'https://web.ifzq.gtimg.cn';

/**
 * 分钟 K 线(`mkline`)的 origin。
 *
 * 与日线相反:`web.ifzq.gtimg.cn` 的 `mkline` 实测 301 到 `web3.ifzq.gtimg.cn`,
 * 而后者在当前网络 TLS 握手失败;`ifzq.gtimg.cn` 的 `mkline` 是 200。两个端点
 * 各用各的主机,不是可合并的重复常量。
 */
export const MINUTE_BASE_URL = 'https://ifzq.gtimg.cn';

/** 单次请求的根数上限:腾讯一次最多给约 320 根。 */
export const MAX_LIMIT = 320;
