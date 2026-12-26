/**
 * 入口配置：Massive 的配额档决定令牌闸的每分钟上限。
 *
 * 官方文档：免费 Basic 档每个资产类别 5 次/分钟，付费档对已订阅的资产类别不限。
 * 档位在注册期读取（闸是注册期数据），改档要重新加载插件。
 *
 * @module dsh-invest-provider-massive/config
 */

import z from '@deepseek-ai/schemastery';

/** 入口配置 schema；`plan` 只认 free / paid，`loose` 让过期值降级。 */
export const Config = z.object({
  stream: z.string().default('auto').loose(),
  optionUnderlyings: z.array(z.string()).default([]).loose(),
  plan: z.string().default('free').loose(),
});

/** loader 行 `config:` 的形状。 */
export interface ConfigInput {
  readonly plan?: unknown;
  readonly stream?: unknown;
  readonly optionUnderlyings?: readonly string[];
}

/** 配额档。`paid` = 已订阅的资产类别不限请求数。 */
export type MassivePlan = 'free' | 'paid';

/**
 * 读配额档。
 * @param input - loader 行配置。
 * @returns `free` 或 `paid`；不认识的值按 `free`。
 */
export function readPlan(input: ConfigInput | undefined): MassivePlan {
  return input?.plan === 'paid' ? 'paid' : 'free';
}

export type MassiveFeed = 'off' | 'delayed' | 'realtime';

/** 免费档默认走宿主轮询，允许按实际订阅单独配置推送。 */
export function readFeed(config?: ConfigInput): MassiveFeed {
  const feed = config?.stream;
  if (feed === 'off' || feed === 'delayed' || feed === 'realtime') return feed;
  return readPlan(config) === 'paid' ? 'realtime' : 'off';
}
