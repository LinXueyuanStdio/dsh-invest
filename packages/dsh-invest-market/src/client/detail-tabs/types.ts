/**
 * 详情 tab 的注册规格：id、模板、可见性、渲染。
 *
 * 数据来源与状态由每个 tab 自己通过 `useDetailSources` 负责；这一层只回答
 * 「什么时候出现」。
 *
 * @module dsh-invest-market/client/detail-tabs/types
 */

import type { ReactNode } from 'react';
import type { DetailContext } from 'dsh-invest/client/service';
import type { DictKey } from '../i18n.ts';
import type { DatasetCache } from '../dataset-cache.ts';
import type { LocaleSource } from '../i18n.ts';
import type { InvestDataApi } from 'dsh-invest/client/service';

/** tab 渲染拿到的依赖。 */
export interface DetailTabDeps {
  readonly data: InvestDataApi;
  readonly cache: DatasetCache;
  readonly localeSource: LocaleSource;
}

/** 一条 tab 注册。 */
export interface DetailTabSpec {
  /** `<plugin>:<local>`，本插件统一 `market:` 前缀。 */
  readonly id: `market:${string}`;
  readonly titleKey: DictKey;
  /** 只在这些模板下出现；核心 tab 的 `defaults.tabs` 仍由核心管。 */
  readonly templates: readonly string[];
  readonly order?: number;
  /** 额外的可见性判定（必须纯、快）。 */
  when?(ctx: DetailContext): boolean;
  render(ctx: DetailContext, deps: DetailTabDeps): ReactNode;
}
