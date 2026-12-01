/**
 * 数据源清单（`/sources` 的投影）在浏览器里的唯一一份。
 *
 * 首页、行情、自选、设置各页都要同一份清单；以前每处各读一次、各存一份。
 * 这里收成一份：进程内一次求值，投影进 `localStorage` 供刷新后首帧使用，
 * 并发请求合并成一次。宿主侧同一份 JSON 带 ETag 与 60 秒缓存。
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

/** 存储键；投影形状变了就换版本。 */
export const SOURCES_STORAGE_KEY = 'dsh-invest:sources:v1';

const SOURCES_TTL_MS = 24 * 60 * 60 * 1000;

let cached: { readonly sources: readonly InvestSourceInfo[]; readonly at: number } | undefined;
let inflight: Promise<SourcesLoad | undefined> | undefined;
const listeners = new Set<() => void>();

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
    const sources = record.sources.flatMap((row): InvestSourceInfo[] => {
      const source = projectSourceInfo(row);
      return source === undefined ? [] : [source];
    });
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

/**
 * 读一次 `/sources`：并发调用共用同一次请求；失败退回缓存。
 * @returns 失败且无缓存时 undefined。
 */
export async function loadSources(): Promise<SourcesLoad | undefined> {
  if (inflight !== undefined) return inflight;
  inflight = (async (): Promise<SourcesLoad | undefined> => {
    try {
      const response = await fetch('/dsh-invest/sources', {
        headers: withSessionHeader({ accept: 'application/json' }),
      });
      if (!response.ok) throw new Error(`读取数据源失败(HTTP ${response.status})`);
      const payload = (await response.json()) as { sources?: unknown };
      if (!Array.isArray(payload?.sources)) throw new Error('数据源列表形状不对');
      const sources = payload.sources.flatMap((row): InvestSourceInfo[] => {
        const source = projectSourceInfo(row);
        return source === undefined ? [] : [source];
      });
      cached = { sources, at: Date.now() };
      writeStoredSources(sources);
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch {
          /* 一个订阅者抛错不该让其余的收不到 */
        }
      }
      return { sources, fromCache: false };
    } catch {
      const fallback = peekSources();
      return fallback === undefined ? undefined : { sources: fallback, fromCache: true };
    } finally {
      inflight = undefined;
    }
  })();
  return inflight;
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

/** 清空内存与存储（测试用）。 */
export function resetSourcesStore(): void {
  cached = undefined;
  inflight = undefined;
  try {
    storageOrNull()?.removeItem(SOURCES_STORAGE_KEY);
  } catch {
    /* 没有存储时无事可做 */
  }
}
