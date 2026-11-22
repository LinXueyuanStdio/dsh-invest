/**
 * 稳定 id 与排序。
 *
 * 页签 id 是**跨 bundle 的身份**:插件重挂、语言切换时都用它去重,改一个字
 * 的表现是「旧页签还在、新页签又多一个」。
 * @module dsh-invest-executor-context/client/constants
 */

/** 页签 id:`<plugin>:<local>`。 */
export const TAB_ID = 'executor-context:trade-dynamics';

/** 排序:轨迹(10)之后、交易详情(20)之前——先看「发生了什么」,再看账户账本。 */
export const TAB_ORDER = 15;

/** 第二个页签:动作目录(Compose / invest_action / 本会话调试)。 */
export const ACTIONS_TAB_ID = 'executor-context:actions';

/** 紧跟在交易动态之后、交易详情之前。 */
export const ACTIONS_TAB_ORDER = 17;
