/**
 * 出站端口 —— 插件拿到的**唯一**网络入口。
 *
 * 与 `host/feed` 的 `FetchJson` 形状一致，但类型住在契约层：插件不该 import
 * 宿主实现，否则产物里会出现第二份核心。迁移完成后 `host/feed` 会 re-export 这里。
 *
 * @module dsh-invest/shared/plugin/ports
 */

import type { ProxySettings } from '../settings.ts';

/** 一次 HTTP 请求。 */
export interface HttpRequest {
  readonly url: string;
  readonly init?: {
    readonly method?: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
  };
}

/** 核心注入的 JSON 读取面。 */
export type JsonFetcher = (
  url: string,
  init?: {
    readonly method?: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly signal?: AbortSignal;
  },
) => Promise<{ readonly status: number; readonly body: unknown }>;

/** 一次插件操作能拿到的端口。 */
export interface DataPorts {
  readonly fetchJson: JsonFetcher;
  readonly signal?: AbortSignal;
}

/** 代理设置沿用核心的 `ProxySettings`。 */
export type ProxyConfig = ProxySettings;
