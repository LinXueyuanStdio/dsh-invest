/**
 * 标的详情的纯模型：section 状态、符号解析与三个读取器。
 *
 * 这里不 import React、不 import 组件。旧的 `stock-detail-panel` 与新的
 * `instrument/*` 都从这一份读，避免 controller 反向依赖一个组件文件。
 *
 * @module dsh-invest/client/detail-model
 */

import type {
  DepthSnapshot,
  DetailSection,
  DetailSource,
  NewsFeed,
  ProfileDocument,
} from '../shared/detail.ts';

/** 把双语常量取成当前语言。 */
export function copy(locale: 'zh' | 'en', zh: string, en: string): string {
  return locale === 'en' ? en : zh;
}

/** 一个 tab 的状态。 */
export interface DetailSectionState {
  readonly status: 'loading' | 'ready' | 'empty' | 'error';
  readonly data?: unknown;
  readonly source?: DetailSource;
  readonly asOf?: number;
  readonly fetchedAt?: number;
  readonly stale?: boolean;
  readonly message?: string;
  readonly code?: string;
  readonly retryable?: boolean;
  readonly nextCursor?: string;
}

/** 从 Vela 标的解析 venue/ticker。 */
export function parseDetailSymbol(symbol: string | undefined): { venue: string; ticker: string } {
  const text = typeof symbol === 'string' ? symbol : '';
  const at = text.indexOf(':');
  if (at < 0) return { venue: '', ticker: text.trim() };
  return {
    venue: text.slice(0, at).toLowerCase(),
    ticker: text.slice(at + 1).trim(),
  };
}

export function initialDetailState(): Record<DetailSection, DetailSectionState> {
  return {
    news: { status: 'loading' },
    announcements: { status: 'loading' },
    profile: { status: 'loading' },
    depth: { status: 'loading' },
  };
}

/** 取已读到的资讯;还没读到或 section 不匹配时 undefined。 */
export function newsOf(state: DetailSectionState): NewsFeed | undefined {
  return state.data as NewsFeed | undefined;
}

/** 取已读到的简况。 */
export function profileOf(state: DetailSectionState): ProfileDocument | undefined {
  return state.data as ProfileDocument | undefined;
}

/** 取已读到的盘口。 */
export function depthOf(state: DetailSectionState): DepthSnapshot | undefined {
  return state.data as DepthSnapshot | undefined;
}
