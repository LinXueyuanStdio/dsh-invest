/**
 * host 半的入口配置：loader 行 `config:` 与 Plugins 页表单的同一份 schema。
 *
 * 这里只有一项：`hostPage`。它是**宿主侧可读**的全局开关（旧版只写在浏览器
 * localStorage 里，后台投递读不到），`delivery: 'host'` 的订阅在创建时必须看到它。
 * 字段 `.volatile()`（在线改不重挂）+ `.loose()`（过期值降级为默认）。
 *
 * `.volatile()` 解析出来是 `Volatile` 引用，读当前值必须 `get()` —— 见 `currentValue`。
 *
 * @module dsh-invest-schedule/config
 */

import z from '@deepseek-ai/schemastery';

/** 默认值：允许宿主投递。单条订阅仍默认 `inbox`，所以不会凭空多发消息。 */
export const DEFAULT_HOST_PAGE = true;

/**
 * 在宿主真的提供 `.volatile()` 时标上它（老 schemastery 上退化为不可在线编辑）。
 * @param field - 字段 schema。
 * @returns 标好（或原样）的 schema。
 */
export function volatileField<S extends z>(field: S): S {
  const volatile = (field as unknown as { volatile?: () => S }).volatile;
  return typeof volatile === 'function' ? volatile.call(field) : field;
}

/** 入口配置 schema。 */
export const Config = z.object({
  hostPage: volatileField(z.boolean().default(DEFAULT_HOST_PAGE).loose()),
});

/** loader 行 `config:` 的形状（volatile 字段不是普通值）。 */
export interface ConfigInput {
  readonly hostPage?: unknown;
}

/** 解析后的配置。 */
export interface ScheduleConfig {
  readonly hostPage: boolean;
}

/** 从配置里读一项的**当前值**。 */
export function currentValue(field: unknown): unknown {
  if (typeof field !== 'object' || field === null) return field;
  const get = (field as { get?: unknown }).get;
  if (typeof get !== 'function') return field;
  try {
    return (get as () => unknown).call(field);
  } catch {
    return undefined;
  }
}

/**
 * 把入口配置收窄成一份可用配置。
 * @param config - 入口配置（可空）。
 * @returns 配置。
 */
export function resolveConfig(config: ConfigInput | undefined): ScheduleConfig {
  const value = currentValue(config?.hostPage);
  return { hostPage: typeof value === 'boolean' ? value : DEFAULT_HOST_PAGE };
}
