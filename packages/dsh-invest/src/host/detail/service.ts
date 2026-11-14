/**
 * 「标的详情」的读取编排：provider 选择 + 缓存 + 单飞 + 错误归一。
 *
 * 这一层不碰任何交易所知识。它只回答四个问题：
 *  1. 这个 `(venue,ticker,section)` 该问哪些 provider（按 priority）；
 *  2. 谁先成功就用谁，剩下的错误什么时候该记住；
 *  3. 同一个 key 的并发读只打一次上游；
 *  4. 成功结果缓存多久，失败为什么不缓存。
 *
 * @module dsh-invest/host/detail/service
 */

import { describeError } from '../../shared/errors.ts';
import { createLru, type Lru } from '../feed/lru.ts';
import type { WorkspaceHints } from '../workspace.ts';
import type {
  DetailErrorCode,
  DetailConnect,
  DetailFetchJson,
  DetailLive,
  DetailLivePorts,
  DetailPorts,
  DetailQuery,
  DetailResponse,
  DetailResult,
  DetailSection,
  InvestDetailsCatalog,
} from '../../shared/detail.ts';

/** 每个 section 的缓存 TTL。 */
const TTL_MS: Readonly<Record<DetailSection, number>> = {
  depth: 2_000,
  news: 60_000,
  profile: 600_000,
};

/** 缓存条目上限。 */
const CACHE_ENTRIES = 96;

/** 构造参数。 */
export interface DetailServiceDeps {
  readonly registry: InvestDetailsCatalog;
  readonly fetchJsonFor: (hints: WorkspaceHints) => Promise<DetailFetchJson>;
  /** 上游 WS 面；缺省时所有 provider 都退回 REST 轮询。 */
  readonly connect?: DetailConnect;
  /**
   * 按工作区解一次凭据。只有源声明了 `requiresApiKey` 或有签名需求时才会被
   * provider 读取；核心不判断哪个源需要，统一注入，provider 不认就忽略。
   */
  readonly credentialsFor?: (venue: string, hints: WorkspaceHints)
    => Promise<Readonly<Record<string, string>> | undefined>;
  readonly now?: () => number;
  readonly warn?: (message: string) => void;
}

/** 读取编排面。 */
export interface DetailService {
  read(
    section: DetailSection,
    query: DetailQuery,
    hints: WorkspaceHints,
  ): Promise<DetailResponse<unknown>>;
  /** 尝试拿一个 provider 的上游推送；没有 provider 支持时 undefined。 */
  live(
    section: DetailSection,
    query: DetailQuery,
    hints: WorkspaceHints,
    onResult: (result: DetailResult<unknown>) => void,
  ): Promise<DetailLive | undefined>;
}

/** 一条缓存。 */
interface CacheEntry {
  readonly at: number;
  readonly value: DetailResponse<unknown>;
}

/** section 的中文/英文名。 */
const SECTION_TEXT: Readonly<Record<DetailSection, { zh: string; en: string }>> = {
  news: { zh: '资讯', en: 'news' },
  profile: { zh: '简况', en: 'profile' },
  depth: { zh: '盘口', en: 'depth' },
};

/** 缓存 key。 */
function keyOf(section: DetailSection, query: DetailQuery): string {
  return [
    section,
    query.venue,
    query.ticker,
    query.locale,
    query.limit ?? '',
    query.cursor ?? '',
  ].join('\u0000');
}

/** 失败是否默认可重试。 */
function retryableOf(code: DetailErrorCode): boolean {
  return code !== 'not-covered' && code !== 'bad-args';
}

/** 一个失败响应。 */
function failure(
  code: DetailErrorCode,
  message: string,
  retryable = retryableOf(code),
): DetailResponse<never> {
  return { ok: false, code, message, retryable };
}

/** 没有 provider 时的说明。 */
function notCovered(section: DetailSection, locale: 'zh' | 'en'): DetailResponse<never> {
  const text = SECTION_TEXT[section];
  return failure(
    'not-covered',
    locale === 'en'
      ? `No provider has ${text.en} for this instrument.`
      : `没有数据源提供这个标的的${text.zh}。`,
  );
}

/**
 * 造一个详情读取服务。
 * @param deps - 注册表、出站面工厂与诊断。
 * @returns 单例服务；缓存与单飞都挂在它上面。
 */
export function createDetailService(deps: DetailServiceDeps): DetailService {
  const now = deps.now ?? Date.now;
  const warn = deps.warn ?? (() => { /* 没有诊断出口时静默 */ });
  const cache: Lru<string, CacheEntry> = createLru({ capacity: CACHE_ENTRIES });
  const flights = new Map<string, Promise<DetailResponse<unknown>>>();

  const read = async (
    section: DetailSection,
    query: DetailQuery,
    hints: WorkspaceHints,
  ): Promise<DetailResponse<unknown>> => {
    const key = keyOf(section, query);
    // provider 集合变了（插件晚到/卸载/优先级变化）时旧结果不能再当首选：
    // 否则先注册的低优先级 provider 会被 10 分钟缓存钉住。
    const cacheKey = `${key}\u0002${deps.registry.signature()}`;
    const cached = cache.get(cacheKey);
    if (cached !== undefined && now() - cached.at < TTL_MS[section]) return cached.value;

    // 成功结果按 section/标的共享；单飞按工作区分开，避免 A 工作区的出站端口
    // 被 B 工作区的并发读复用。
    const flightKey = `${key}\u0001${typeof hints.workspace === 'string' ? hints.workspace : ''}`;
    const existing = flights.get(flightKey);
    if (existing !== undefined) return existing;

    const flight = (async (): Promise<DetailResponse<unknown>> => {
      let fetchJson: DetailFetchJson;
      try {
        fetchJson = await deps.fetchJsonFor(hints);
      } catch (error) {
        return failure('upstream-error', `读取行情配置失败：${describeError(error)}`);
      }
      /*
       * 凭据与出站面同一条工作区解析：provider 只拿到 `q.credentials`，不再自己
       * 读 `process.env`。解不到不阻塞公共详情（资讯/简况本来就不需要 Key）。
       */
      let effective = query;
      if (effective.credentials === undefined && deps.credentialsFor !== undefined) {
        const credentials = await deps.credentialsFor(effective.venue, hints).catch(() => undefined);
        if (credentials !== undefined) effective = { ...effective, credentials };
      }

      const candidates = deps.registry
        .providers({ venue: query.venue, ticker: query.ticker })
        .filter((provider) => typeof provider[section] === 'function');
      let remembered: DetailResponse<never> | undefined;
      let lastNotCovered: DetailResponse<never> | undefined;

      for (const provider of candidates) {
        const method = provider[section] as (
          q: DetailQuery,
          p: DetailPorts,
        ) => Promise<DetailResult<unknown>>;
        let result: DetailResult<unknown>;
        try {
          result = await method.call(provider, effective, {
            fetchJson, now, warn,
            ...(effective.credentials === undefined ? {} : { credentials: effective.credentials }),
          });
        } catch (error) {
          const thrown = failure('upstream-error', describeError(error));
          warn(`详情 ${section} ${provider.id}: ${thrown.ok === false ? thrown.message : ''}`);
          if (remembered === undefined) remembered = thrown;
          continue;
        }

        if (result.ok === true) {
          const response: DetailResponse<unknown> = {
            ok: true,
            section,
            source: { id: provider.id, label: provider.label },
            asOf: result.asOf,
            fetchedAt: now(),
            ...(result.stale === true ? { stale: true } : {}),
            data: result.data,
          };
          cache.set(cacheKey, { at: now(), value: response });
          return response;
        }

        const code: DetailErrorCode = result.code;
        const message = result.message.trim() !== '' ? result.message : `详情 ${section} ${provider.id} 读取失败。`;
        const failed = failure(code, message, result.retryable ?? retryableOf(code));
        warn(`详情 ${section} ${provider.id}: ${message}`);
        if (code === 'not-covered') lastNotCovered = failed;
        if (remembered === undefined && code !== 'not-covered' && code !== 'unavailable') remembered = failed;
      }

      return remembered ?? lastNotCovered ?? notCovered(section, query.locale);
    })();

    flights.set(flightKey, flight);
    try {
      return await flight;
    } finally {
      flights.delete(flightKey);
    }
  };

  const live = async (
    section: DetailSection,
    query: DetailQuery,
    hints: WorkspaceHints,
    onResult: (result: DetailResult<unknown>) => void,
  ): Promise<DetailLive | undefined> => {
    if (deps.connect === undefined) return undefined;
    const candidates = deps.registry
      .providers({ venue: query.venue, ticker: query.ticker })
      .filter((provider) => typeof provider.live === 'function');
    if (candidates.length === 0) return undefined;
    let fetchJson: DetailFetchJson;
    try {
      fetchJson = await deps.fetchJsonFor(hints);
    } catch (error) {
      warn(`详情 ${section} 推送：读取行情配置失败：${describeError(error)}`);
      return undefined;
    }
    let effective = query;
    if (effective.credentials === undefined && deps.credentialsFor !== undefined) {
      const credentials = await deps.credentialsFor(effective.venue, hints).catch(() => undefined);
      if (credentials !== undefined) effective = { ...effective, credentials };
    }
    for (const provider of candidates) {
      try {
        const handle = await provider.live!(
          section,
          effective,
          {
            fetchJson,
            now,
            warn,
            ...(effective.credentials === undefined ? {} : { credentials: effective.credentials }),
            connect: (url, extra) => deps.connect!(url, {
              ...(hints.workspace === undefined ? {} : { workspace: hints.workspace }),
              ...(typeof hints.sessionId === 'string' ? { sessionId: hints.sessionId } : {}),
              venue: query.venue,
              ...extra,
            }),
          } satisfies DetailLivePorts,
          onResult,
        );
        if (handle !== undefined) {
          return {
            close: () => { handle.close(); },
            source: { id: provider.id, label: provider.label },
          };
        }
      } catch (error) {
        warn(`详情 ${section} ${provider.id} 推送失败，回退 REST：${describeError(error)}`);
      }
    }
    return undefined;
  };

  return { read, live };
}
