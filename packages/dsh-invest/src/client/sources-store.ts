/**
 * 数据源清单（`/sources`）在浏览器里的唯一一份。
 *
 * 首页、行情、自选、设置各页都要同一份清单；以前每处各读一次、各存一份。
 * 这里收成一份：进程内一次求值，投影进 `localStorage` 供刷新后首帧使用，
 * 60 秒内（宿主 `max-age` 同值）共用同一次请求与解析结果。宿主侧同一份 JSON
 * 带 ETag 与 60 秒缓存。
 *
 * 缓存按 fetch 实现分桶：宿主注入的传输层与全局 `fetch` 各有一份，测试互不串味。
 *
 * @module dsh-invest/client/sources-store
 */

import { withSessionHeader } from './session.ts';

/** 一条数据源投影（只保留界面用到的字段）。 */
export interface InvestSourceInfo {
  readonly id: string;
  readonly label: { readonly zh: string; readonly en: string };
  readonly assetClass?: string;
  readonly marketType?: string;
  readonly order?: number;
  readonly aliases?: readonly string[];
  readonly venue?: { readonly capabilities: { readonly enumerate: boolean } };
}

/** 一次读取的结果。 */
export interface SourcesLoad {
  readonly sources: readonly InvestSourceInfo[];
  /** 这次请求失败，列表来自缓存。 */
  readonly fromCache: boolean;
}

/** 原始行的一次读取结果；设置面自己投影成完整 `PluginSourceInfo`。 */
export interface SourceRowsLoad {
  readonly rows: readonly unknown[];
  readonly at: number;
  /** 这次没有发请求，行来自 60 秒窗口内或失败前的缓存。 */
  readonly fromCache: boolean;
}

/** 读取 `/sources` 的传输层（`FetchLike` 的结构切面）。 */
export type SourcesFetch = (
  input: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** 读取失败；消息保留宿主返回的说明，设置面直接抛给调用方。 */
export class SourcesReadError extends Error {}

/** 存储键；投影形状变了就换版本。 */
export const SOURCES_STORAGE_KEY = 'dsh-invest:sources:v1';

const SOURCES_TTL_MS = 24 * 60 * 60 * 1000;
/** 与宿主 `/sources` 的 `cache-control: max-age=60` 对齐。 */
const SOURCES_FRESH_MS = 60_000;
const SOURCES_TIMEOUT_MS = 10_000;

let cached: { readonly sources: readonly InvestSourceInfo[]; readonly at: number } | undefined;
const listeners = new Set<() => void>();

/** 一个传输层自己的原始行缓存与单飞。 */
interface TransportState {
  snapshot?: { readonly rows: readonly unknown[]; readonly at: number };
  inflight?: Promise<SourceRowsLoad>;
}

let transports = new WeakMap<object, TransportState>();

/** 没有注入传输层时的兜底；按调用时的全局 `fetch` 走。 */
const GLOBAL_FETCH: SourcesFetch = (input, init) => globalThis.fetch(input, init);

/** 取存储；访问 `globalThis.localStorage` 本身可能抛。 */
function storageOrNull(): Storage | null {
  try {
    const found = globalThis.localStorage;
    return typeof found?.getItem === 'function' ? found : null;
  } catch {
    return null;
  }
}

/**
 * 把一条 `/sources` 行（或存下来的一份）投影成界面形状。
 * @param value - 原始行。
 * @returns 形状不认时 undefined。
 */
export function projectSourceInfo(value: unknown): InvestSourceInfo | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const row = value as Record<string, unknown>;
  const id = typeof row['id'] === 'string' ? row['id'].trim() : '';
  if (id === '') return undefined;
  const label = typeof row['label'] === 'object' && row['label'] !== null
    ? row['label'] as Record<string, unknown>
    : undefined;
  const zh = typeof label?.['zh'] === 'string' && label['zh'] !== '' ? label['zh'] : id;
  const en = typeof label?.['en'] === 'string' && label['en'] !== '' ? label['en'] : id;
  const aliases = Array.isArray(row['aliases'])
    ? row['aliases'].filter((one): one is string => typeof one === 'string' && one.trim() !== '')
    : [];
  const venue = typeof row['venue'] === 'object' && row['venue'] !== null
    ? row['venue'] as Record<string, unknown>
    : undefined;
  const capabilities = typeof venue?.['capabilities'] === 'object' && venue['capabilities'] !== null
    ? venue['capabilities'] as Record<string, unknown>
    : undefined;
  return {
    id,
    label: { zh, en },
    ...(typeof row['assetClass'] === 'string' ? { assetClass: row['assetClass'] } : {}),
    ...(typeof row['marketType'] === 'string' ? { marketType: row['marketType'] } : {}),
    ...(typeof row['order'] === 'number' && Number.isFinite(row['order']) ? { order: row['order'] } : {}),
    ...(aliases.length === 0 ? {} : { aliases }),
    ...(venue === undefined ? {} : { venue: { capabilities: { enumerate: capabilities?.['enumerate'] === true } } }),
  };
}

/** 原始行 → 界面投影，丢掉认不出的行。 */
function projectRows(rows: readonly unknown[]): readonly InvestSourceInfo[] {
  return rows.flatMap((row): InvestSourceInfo[] => {
    const source = projectSourceInfo(row);
    return source === undefined ? [] : [source];
  });
}

/** 读上次存下的清单。 */
function storedSources(now = Date.now()): readonly InvestSourceInfo[] | undefined {
  const storage = storageOrNull();
  if (storage === null) return undefined;
  try {
    const raw = storage.getItem(SOURCES_STORAGE_KEY);
    if (raw === null || raw === '') return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return undefined;
    const record = parsed as { at?: unknown; sources?: unknown };
    if (typeof record.at !== 'number' || !Number.isFinite(record.at)) return undefined;
    if (now - record.at > SOURCES_TTL_MS) return undefined;
    if (!Array.isArray(record.sources)) return undefined;
    const sources = projectRows(record.sources);
    // 整份都坏掉与「一个源都没注册」不是同一种状态。
    return record.sources.length > 0 && sources.length === 0 ? undefined : sources;
  } catch {
    return undefined;
  }
}

/** 存下这次读到的清单；写失败（配额/隐私模式）不影响当前页面。 */
function writeStoredSources(sources: readonly InvestSourceInfo[], now = Date.now()): void {
  const storage = storageOrNull();
  if (storage === null) return;
  try {
    storage.setItem(SOURCES_STORAGE_KEY, JSON.stringify({ at: now, sources }));
  } catch {
    /* 下个页面重读即可 */
  }
}

/** 新数据到了：更新内存与存储，再通知订阅者。 */
function publish(rows: readonly unknown[], at: number): void {
  const sources = projectRows(rows);
  cached = { sources, at };
  writeStoredSources(sources, at);
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      /* 一个订阅者抛错不该让其余的收不到 */
    }
  }
}

/**
 * 首帧可用的清单：先用内存里那份，其次 `localStorage` 里 24 小时内的。
 * @returns 没有缓存时 undefined。
 */
export function peekSources(): readonly InvestSourceInfo[] | undefined {
  if (cached !== undefined) return cached.sources;
  const stored = storedSources();
  if (stored !== undefined) cached = { sources: stored, at: Date.now() };
  return cached?.sources;
}

/** 从响应体里取一句人话（与设置面的信封一致）。 */
function sourcesMessageOf(body: Record<string, unknown> | null): string | undefined {
  if (body === null) return undefined;
  if (typeof body['message'] === 'string') return body['message'];
  const error = body['error'];
  if (typeof error === 'object' && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return undefined;
}

/** 真正发一次请求并读出 `sources` 数组。 */
async function readRows(fetchImpl: SourcesFetch): Promise<readonly unknown[]> {
  const response = await fetchImpl('/dsh-invest/sources', {
    headers: withSessionHeader({ accept: 'application/json' }),
    signal: AbortSignal.timeout(SOURCES_TIMEOUT_MS),
  });
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  const record = typeof body === 'object' && body !== null && !Array.isArray(body)
    ? body as Record<string, unknown>
    : null;
  if (!response.ok) {
    throw new SourcesReadError(sourcesMessageOf(record) ?? `读取数据源失败(HTTP ${response.status})`);
  }
  const rows = record?.['sources'];
  if (!Array.isArray(rows)) throw new SourcesReadError('数据源响应形状不符:缺 sources 数组。');
  return rows;
}

/** 传输层对应的缓存桶；同一个 fetch 实现共用一份。 */
function stateOf(fetchImpl: SourcesFetch | undefined): TransportState {
  const key = (fetchImpl ?? globalThis.fetch ?? GLOBAL_FETCH) as object;
  let state = transports.get(key);
  if (state === undefined) {
    state = {};
    transports.set(key, state);
  }
  return state;
}

/**
 * 读一次原始行：60 秒窗口内直接用缓存；并发调用共用同一次请求。
 *
 * 失败时若有旧快照就返回旧的（`fromCache`），没有才抛 {@link SourcesReadError}
 * —— 设置面要看到失败原因，展示面自己回落到 `peekSources()`。
 * @param fetchImpl - 注入的传输层；省略走全局 `fetch`。
 * @returns 原始行；不会返回 undefined。
 */
export async function loadSourceRows(fetchImpl?: SourcesFetch): Promise<SourceRowsLoad> {
  const state = stateOf(fetchImpl);
  if (state.snapshot !== undefined && Date.now() - state.snapshot.at < SOURCES_FRESH_MS) {
    // 与 HTTP 的 max-age=60 同义：窗口内的快照就是当前结果，不是「退回旧数据」。
    return { ...state.snapshot, fromCache: false };
  }
  if (state.inflight !== undefined) return state.inflight;
  const pending = (async (): Promise<SourceRowsLoad> => {
    try {
      const rows = await readRows(fetchImpl ?? GLOBAL_FETCH);
      const snapshot = { rows, at: Date.now() };
      state.snapshot = snapshot;
      publish(rows, snapshot.at);
      return { ...snapshot, fromCache: false };
    } catch (error) {
      if (state.snapshot !== undefined) return { ...state.snapshot, fromCache: true };
      throw error;
    } finally {
      state.inflight = undefined;
    }
  })();
  state.inflight = pending;
  return pending;
}

/**
 * 读一次 `/sources`：走共享的 {@link loadSourceRows}，失败退回缓存。
 * @returns 失败且无缓存时 undefined。
 */
export async function loadSources(): Promise<SourcesLoad | undefined> {
  let loaded: SourceRowsLoad;
  try {
    loaded = await loadSourceRows();
  } catch {
    const fallback = peekSources();
    return fallback === undefined ? undefined : { sources: fallback, fromCache: true };
  }
  if (cached !== undefined) return { sources: cached.sources, fromCache: loaded.fromCache };
  const sources = projectRows(loaded.rows);
  cached = { sources, at: loaded.at };
  return { sources, fromCache: loaded.fromCache };
}

/**
 * 订阅「清单被新数据替换」；首帧读缓存时不通知。
 * @param listener - 回调。
 * @returns 取消订阅。
 */
export function subscribeSources(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 清空内存、各传输层的缓存与存储（测试用）。 */
export function resetSourcesStore(): void {
  cached = undefined;
  transports = new WeakMap();
  try {
    storageOrNull()?.removeItem(SOURCES_STORAGE_KEY);
  } catch {
    /* 没有存储时无事可做 */
  }
}
