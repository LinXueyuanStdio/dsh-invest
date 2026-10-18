/**
 * 由其他 DSH 插件提供的数据源描述。
 *
 * 这一层只承载「设置页要显示什么」,不承载取数协议:插件的数据源实现挂在
 * `ctx.investSources` 注册表上,设置页通过 Host 的只读路由拿到这份元数据。
 * 真正的行情接入仍由各插件自己的 host 半负责,核心不 import 它们。
 *
 * @module dsh-invest/shared/sources
 */

/** 一条插件数据源的展示信息。 */
export interface PluginSourceInfo {
  /** 稳定 id;同一插件重复注册由注册表拒绝。 */
  readonly id: string;
  /** 展示名。 */
  readonly label: string;
  /** 一句话说明(可选)。 */
  readonly description?: string;
}
