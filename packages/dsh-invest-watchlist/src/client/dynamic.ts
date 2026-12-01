/**
 * 动态分组客户端 API。
 *
 * 模型列表、候选池与选股都在 host（`ctx.llm` + 标的目录 + 报价服务）；浏览器
 * 只发 prompt、模型与数据源，宿主自己构建候选池并只接受池里出现过的 id。
 *
 * @module dsh-invest-watchlist/client/dynamic
 */

import type { FetchLike } from './api.ts';
import type { WatchlistDynamicGroup } from 'dsh-invest/client/service';
import {
  normalizeDynamicSources,
  type DynamicSourceInfo,
} from '../shared/dynamic.ts';

export interface DynamicModelInfo {
  readonly provider: string;
  readonly id: string;
  readonly name: string;
}

export interface DynamicCandidateInput {
  readonly instrumentId: string;
  /** 目录里的行情来源；宿主存 membership 时不再拆 id。 */
  readonly provider?: string;
  /** 制度化的市场键（`spot` / `linear-usdt` …）；同一 venue 的现货与永续可能共用 ticker。 */
  readonly market?: string;
  readonly code?: string;
  readonly name?: string;
  readonly base?: string;
  readonly quote?: string;
  /** 目录里的交易状态；`rules` 模式可以按它筛。 */
  readonly status?: string;
  /** 目录里的资产类别；`rules` 模式可以按它筛。 */
  readonly assetClass?: string;
  readonly type?: string;
  readonly price?: number;
  readonly pct?: number;
  readonly amount?: number;
}

/** 一个源在候选池里的读数。 */
export interface DynamicCandidateSourceReport {
  readonly id: string;
  readonly rows: number;
  readonly quoted: number;
  readonly truncated: boolean;
}

/** 一次候选池构建的结果。 */
export interface DynamicCandidatePool {
  readonly candidates: readonly DynamicCandidateInput[];
  readonly sources: readonly DynamicCandidateSourceReport[];
  /** 目录还在建：这次没有数据，稍后重试。 */
  readonly warming: boolean;
}

export interface DynamicCandidateRequest {
  readonly sources: readonly string[];
  readonly limit?: number;
}

export interface DynamicRunInput {
  readonly name?: string;
  readonly prompt: string;
  readonly provider: string;
  readonly model: string;
  readonly sources?: readonly string[];
  readonly autoRefresh: boolean;
  readonly intervalSec: number;
  readonly groupId?: string;
}

export interface DynamicApi {
  sources(): Promise<{ ok: true; sources: DynamicSourceInfo[] } | { ok: false; message: string }>;
  models(): Promise<{
    ok: true;
    models: DynamicModelInfo[];
    default?: { provider: string; id: string };
  } | { ok: false; message: string }>;
  candidates(input: DynamicCandidateRequest): Promise<
    { ok: true; pool: DynamicCandidatePool } | { ok: false; message: string }
  >;
  create(input: DynamicRunInput): Promise<{ ok: true; groupId: string } | { ok: false; message: string }>;
  run(input: DynamicRunInput): Promise<{ ok: true; groupId: string } | { ok: false; message: string }>;
}

interface Options {
  readonly fetcher: FetchLike;
  readonly sessionId?: () => string | undefined;
  readonly basePath?: string;
  /** `global` 时所有请求带 `?scope=global`；缺省按会话工作区。 */
  readonly scope?: 'workspace' | 'global';
}

/**
 * 把宿主给的 `label` 折成一行字符串。
 *
 * 宿主的源描述是 `LocalizedText`(`{ zh, en }`)。直接把对象塞进 React 的子节点会抛
 * `Objects are not valid as a React child` —— 而且是在渲染期抛,表现为**整个右侧栏
 * 页签崩掉**(2026-11-04 的 US-11 就是这样,截图里面板一片空白)。
 * @param value - 原始 label。
 * @param locale - 当前语言,缺省按 en → zh 回退。
 * @returns 一行字符串;形状不认识时返回空串。
 */
export function flattenLabel(value: unknown, locale: string | undefined): string {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null) return '';
  const record = value as Record<string, unknown>;
  const order = locale === 'zh' ? ['zh', 'en'] : ['en', 'zh'];
  for (const key of order) {
    const text = record[key];
    if (typeof text === 'string' && text.trim() !== '') return text;
  }
  return '';
}

function messageOf(payload: unknown, fallback: string): string {
  if (typeof payload === 'object' && payload !== null) {
    const message = (payload as { message?: unknown }).message;
    if (typeof message === 'string' && message !== '') return message;
  }
  return fallback;
}

/** 造动态分组客户端。 */
export function createDynamicApi(options: Options): DynamicApi {
  const base = options.basePath ?? '/dsh-invest-watchlist/dynamic';
  const headers = (extra: Record<string, string> = {}): Record<string, string> => {
    const sessionId = options.sessionId?.();
    return {
      accept: 'application/json',
      ...extra,
      ...(sessionId === undefined || sessionId === '' ? {} : { 'x-dsh-invest-session': sessionId }),
    };
  };
  const send = async (path: string, init?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<
    { ok: true; payload: unknown } | { ok: false; message: string }
  > => {
    try {
      const suffix = options.scope === 'global' ? '?scope=global' : '';
      const response = await options.fetcher(`${base}${path}${suffix}`, init);
      let payload: unknown;
      try { payload = await response.json(); } catch { payload = undefined; }
      if (response.ok) return { ok: true, payload };
      return { ok: false, message: messageOf(payload, `HTTP ${response.status}`) };
    } catch (error) {
      return { ok: false, message: String(error) };
    }
  };
  const post = async (path: string, input: unknown) => send(path, {
    method: 'POST',
    headers: headers({ 'content-type': 'application/json' }),
    body: JSON.stringify(input),
  });
  const groupOf = (payload: unknown): string | undefined => {
    if (typeof payload !== 'object' || payload === null) return undefined;
    const id = (payload as { groupId?: unknown }).groupId;
    return typeof id === 'string' ? id : undefined;
  };
  const poolOf = (payload: unknown): DynamicCandidatePool | undefined => {
    if (typeof payload !== 'object' || payload === null) return undefined;
    const record = payload as Record<string, unknown>;
    if (!Array.isArray(record['candidates']) || !Array.isArray(record['sources'])) return undefined;
    return {
      candidates: record['candidates'] as DynamicCandidateInput[],
      sources: record['sources'] as DynamicCandidateSourceReport[],
      warming: record['warming'] === true,
    };
  };
  return {
    async sources() {
      const result = await send('/sources', { method: 'GET', headers: headers() });
      if (!result.ok) return result;
      const sources = (result.payload as { sources?: unknown }).sources;
      if (!Array.isArray(sources)) return { ok: false, message: '数据源列表形状不对' };
      /*
       * label 原样保留双语:折平要发生在**渲染**那一刻(弹窗持有当前 locale),
       * 在这里折会让语言切换后已经拿到的列表停在旧语言。
       */
      const flat = sources.flatMap((raw) => {
        if (typeof raw !== 'object' || raw === null) return [];
        const record = raw as Record<string, unknown>;
        if (typeof record['id'] !== 'string' || record['id'] === '') return [];
        const label = record['label'];
        if (typeof label !== 'object' || label === null) return [];
        const zh = (label as Record<string, unknown>)['zh'];
        const en = (label as Record<string, unknown>)['en'];
        if (typeof zh !== 'string' || typeof en !== 'string') return [];
        return [{
          ...record,
          id: record['id'],
          label: { zh, en },
        } as DynamicSourceInfo];
      });
      return { ok: true, sources: flat };
    },
    async models() {
      const result = await send('/models', { method: 'GET', headers: headers() });
      if (!result.ok) return result;
      const models = (result.payload as { models?: unknown }).models;
      if (!Array.isArray(models)) return { ok: false, message: '模型列表形状不对' };
      const preferred = (result.payload as { default?: unknown }).default;
      const fallback = typeof preferred === 'object' && preferred !== null
        ? preferred as { provider?: unknown; id?: unknown }
        : undefined;
      return {
        ok: true,
        models: models as DynamicModelInfo[],
        ...(typeof fallback?.provider === 'string' && typeof fallback.id === 'string'
          ? { default: { provider: fallback.provider, id: fallback.id } }
          : {}),
      };
    },
    async candidates(input) {
      const result = await post('/candidates', input);
      if (!result.ok) return result;
      const pool = poolOf(result.payload);
      return pool === undefined
        ? { ok: false, message: '候选池形状不对' }
        : { ok: true, pool };
    },
    async create(input) {
      const result = await post('/create', input);
      if (!result.ok) return result;
      const groupId = groupOf(result.payload);
      return groupId === undefined ? { ok: false, message: '创建结果缺少 groupId' } : { ok: true, groupId };
    },
    async run(input) {
      const result = await post('/run', input);
      if (!result.ok) return result;
      const groupId = groupOf(result.payload);
      return groupId === undefined ? { ok: false, message: '刷新结果缺少 groupId' } : { ok: true, groupId };
    },
  };
}

/** 把动态定义转成 run 入参（groupId 由调用方补）。 */
export function inputFromDynamic(group: WatchlistDynamicGroup): DynamicRunInput {
  return {
    prompt: group.prompt,
    provider: group.provider,
    model: group.model,
    sources: normalizeDynamicSources(group.sources ?? []),
    autoRefresh: group.autoRefresh,
    intervalSec: group.intervalSec,
  };
}
