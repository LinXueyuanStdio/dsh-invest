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
import { isNeutralSceneCode, type SceneSample } from '../../shared/invest/scene.ts';
import { createLru, type Lru } from '../feed/lru.ts';
import {
  noteDetailAttempt,
  noteDetailIncumbent,
  orderDetailProviders,
  validateDetailPayload,
  type DetailSelection,
} from './selection.ts';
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
  ProfileDocument,
  ProfileSection,
} from '../../shared/detail.ts';

/** 每个 section 的缓存 TTL。 */
const TTL_MS: Readonly<Record<DetailSection, number>> = {
  depth: 2_000,
  news: 60_000,
  // 公告一天只有几批，比新闻冷得多。
  announcements: 300_000,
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
  /** 按工作区解析代理 URL；给自己建 WS 的 provider（CCXT Pro）用。 */
  readonly proxyFor?: (hints: WorkspaceHints) => Promise<string | undefined>;
  /**
   * 按工作区 + provider 解一次凭据。
   *
   * 核心只对**自己声明了 `requiresApiKey`** 的 provider 调用它，并且每个 provider
   * 各解各的（`providerId` 是过滤轴）：目标 venue 的凭据不能顺着「同一个
   * `q.venue`」漏给另一个 provider（例如目标交易所的 Key 被币种资料源看到）。
   */
  /** @deprecated provider 自己经 `ctx.invest.credentials` 解析；核心不再读 provider 密钥。 */
  readonly credentialsFor?: (venue: string, hints: WorkspaceHints, providerId: string)
    => Promise<Readonly<Record<string, string>> | undefined>;
  readonly now?: () => number;
  readonly warn?: (message: string) => void;
  /**
   * 详情场景的仲裁器；缺省时保持旧行为（按 priority 顺序回退、不记账）。
   * 只在 `news` / `announcements` / `depth` 上生效；`profile` 是合并式，不参与。
   */
  readonly selection?: DetailSelection;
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
  /** 覆盖该 section 的缺省 TTL；休市盘口用更长的一个。 */
  readonly ttl?: number;
}

/** 休市盘口不再变化；缓存 5 分钟，避免 3s 轮询继续打上游。 */
const CLOSED_TTL_MS = 5 * 60_000;

/** section 的中文/英文名。 */
const SECTION_TEXT: Readonly<Record<DetailSection, { zh: string; en: string }>> = {
  news: { zh: '资讯', en: 'news' },
  announcements: { zh: '公告', en: 'announcements' },
  profile: { zh: '简况', en: 'profile' },
  depth: { zh: '盘口', en: 'depth' },
};

/**
 * **合并式** section：同一 section 的多个 provider 成功结果拼接，而不是取第一个。
 *
 * 只有 `profile` 是文档形状（一个 `ProfileDocument` 就是一串可独立渲染的段落），
 * 拼接后仍是合法文档。`news` / `announcements` 是**流**（有时间序与游标），
 * 拼接两条来自不同源的流会让「下一页」失去意义；`depth` 是**快照**，拼接没有语义。
 * 所以这里是白名单，不是默认行为。
 */
const MERGED_SECTIONS: ReadonlySet<DetailSection> = new Set<DetailSection>(['profile']);

/** 一个参与合并的成功结果。 */
interface MergedProfile {
  readonly provider: { readonly id: string; readonly label: { readonly zh: string; readonly en: string } };
  readonly doc: ProfileDocument;
  readonly asOf: number;
}

/**
 * 把多份简况拼成一份。
 *
 * 规则（每条都为了「面板不出现两份同名段」）：
 *  - 标题/副标题/更新时刻取**第一份**（优先级最高的那个源就是主来源）；
 *  - 段落按 provider 顺序拼接，**同 id 的后者丢弃**（React key 与锚点都按 id）；
 *  - warnings 全部保留 —— 可选段失败不该被合并吞掉。
 * @param parts - 按优先级排好序的成功结果。
 * @returns 合并后的一份简况。
 */
function mergeProfiles(parts: readonly MergedProfile[]): ProfileDocument {
  const seen = new Set<string>();
  const sections: ProfileSection[] = [];
  const warnings: string[] = [];
  for (const part of parts) {
    for (const section of part.doc.sections) {
      if (seen.has(section.id)) continue;
      seen.add(section.id);
      sections.push(section);
    }
    if (part.doc.warnings !== undefined) warnings.push(...part.doc.warnings);
  }
  const first = parts[0]!;
  return {
    title: first.doc.title,
    ...(first.doc.subtitle === undefined ? {} : { subtitle: first.doc.subtitle }),
    ...(first.doc.updatedAt === undefined ? {} : { updatedAt: first.doc.updatedAt }),
    sections,
    ...(warnings.length === 0 ? {} : { warnings }),
  };
}

/**
 * 工作区缓存键。
 *
 * 缓存的是「这个工作区里这个标的的详情」；只按 venue/ticker 做键会让 A 工作区
 * 用自己凭据取到的结果被 B 工作区直接复用（而 B 根本没有那份凭据）。
 * `workspace` / `sessionId` / `cwd` 都进键：动作面（detail action）只带 `cwd`，
 * 请求头面带 workspace/session；三者任一不同就不能共用一份结果。
 * @param hints - 本次请求的工作区线索。
 * @returns 稳定字符串；都没有时为空串（等价于旧行为）。
 */
function workspaceKeyOf(hints: WorkspaceHints): string {
  const workspace = typeof hints.workspace === 'string' ? hints.workspace : '';
  const session = typeof hints.sessionId === 'string' ? hints.sessionId : '';
  const cwd = typeof hints.cwd === 'string' ? hints.cwd : '';
  return `${workspace}\u0001${session}\u0001${cwd}`;
}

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

/**
 * 宿主私有的凭据声明。
 *
 * manifest 投影在 provider 上带了 `requiresApiKey`（顶层声明，detail-only 源没有
 * 市场），但它不是共享 wire 契约的一部分，所以这里按结构读取而不是扩 `DetailProvider`。
 * @param provider - 候选 provider。
 * @returns 是否需要宿主解析凭据。
 */
function requiresApiKeyOf(provider: object): boolean {
  return (provider as { readonly requiresApiKey?: boolean }).requiresApiKey === true;
}

/** 失败是否默认可重试。 */
function retryableOf(code: DetailErrorCode): boolean {
  return code !== 'not-covered' && code !== 'bad-args';
}

/** 这次失败是否该算作 provider 的质量问题（不是「不覆盖 / 参数不对 / 未配置」）。 */
function recordableFailure(code: DetailErrorCode): boolean {
  return !isNeutralSceneCode(code);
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

  /** 休市的 depth 结果（含 `marketClosed`）缓存更久。 */
  const remember = (section: DetailSection, key: string, response: DetailResponse<unknown>): void => {
    const closed = section === 'depth'
      && response.ok === true
      && (response.data as { readonly marketClosed?: boolean }).marketClosed === true;
    cache.set(key, {
      at: now(),
      value: response,
      ...(closed ? { ttl: CLOSED_TTL_MS } : {}),
    });
  };

  const read = async (
    section: DetailSection,
    query: DetailQuery,
    hints: WorkspaceHints,
  ): Promise<DetailResponse<unknown>> => {
    if (section === 'depth') return notCovered('depth', query.locale);
    const key = keyOf(section, query);
    // provider 集合变了（插件晚到/卸载/优先级变化）时旧结果不能再当首选：
    // 否则先注册的低优先级 provider 会被 10 分钟缓存钉住。工作区也进键，
    // 否则 A 工作区凭据取到的结果会被 B 工作区复用。
    const cacheKey = `${key}\u0002${deps.registry.signature()}\u0003${workspaceKeyOf(hints)}`;
    const cached = cache.get(cacheKey);
    if (cached !== undefined && now() - cached.at < (cached.ttl ?? TTL_MS[section])) return cached.value;

    // 成功结果按 section/标的共享；单飞按工作区分开，避免 A 工作区的出站端口
    // 被 B 工作区的并发读复用。
    const flightKey = `${key}\u0001${workspaceKeyOf(hints)}`;
    const existing = flights.get(flightKey);
    if (existing !== undefined) return existing;

    const flight = (async (): Promise<DetailResponse<unknown>> => {
      let fetchJson: DetailFetchJson;
      try {
        fetchJson = await deps.fetchJsonFor(hints);
      } catch (error) {
        return failure('upstream-error', `读取行情配置失败：${describeError(error)}`);
      }
      const proxyUrl = await deps.proxyFor?.(hints).catch(() => undefined);
      /*
       * 凭据与出站面同一条工作区解析：provider 只拿到 `q.credentials`，不再自己
       * 读 `process.env`。解不到不阻塞公共详情（资讯/简况本来就不需要 Key）。
       *
       * **只在 provider 自己声明 `requiresApiKey` 时解析**，而且是逐 provider
       * 各解一份：目标 venue 的凭据属于需要它的那个源，不属于同 venue 的所有源。
       */
      const queryFor = async (provider: { id: string }): Promise<DetailQuery> => {
        if (query.credentials !== undefined) return query;
        if (!requiresApiKeyOf(provider) || deps.credentialsFor === undefined) return query;
        const credentials = await deps.credentialsFor(query.venue, hints, provider.id).catch(() => undefined);
        return credentials === undefined ? query : { ...query, credentials };
      };

      const candidates = deps.registry
        .providers({ venue: query.venue, ticker: query.ticker })
        .filter((provider) => typeof (provider as Partial<Record<DetailSection, unknown>>)[section] === 'function');
      /*
       * 详情场景是 core-owned：候选来自 manifest 的 detail 切面，不新增 binding。
       * `profile` 是合并式，顺序仍按 priority；其余 section 交给仲裁器重排并记账。
       */
      const topic = `detail:${section}:${query.venue}:${query.ticker}:${workspaceKeyOf(hints)}`;
      const ordered = MERGED_SECTIONS.has(section)
        ? candidates
        : orderDetailProviders(section, candidates, deps.selection, {
            topic,
            ...(typeof hints.workspace === 'string' ? { workspace: hints.workspace } : {}),
          });
      let remembered: DetailResponse<never> | undefined;
      let lastNotCovered: DetailResponse<never> | undefined;
      const merged: MergedProfile[] = [];
      /** 第一个可归因于源质量的失败；`not-covered` 等不算。 */
      let failedSource: string | undefined;
      let failoverCode: string | undefined;

      for (const provider of ordered) {
        const method = provider[section] as (
          q: DetailQuery,
          p: DetailPorts,
        ) => Promise<DetailResult<unknown>>;
        const effective = await queryFor(provider);
        const started = now();
        let result: DetailResult<unknown>;
        try {
          result = await method.call(provider, effective, {
            fetchJson, now, warn,
            ...(effective.credentials === undefined ? {} : { credentials: effective.credentials }),
            ...(proxyUrl === undefined ? {} : { proxyUrl }),
          });
        } catch (error) {
          const at = now();
          noteDetailAttempt(section, provider.id, {
            at: started,
            ms: Math.max(0, at - started),
            outcome: 'error',
            code: 'upstream-error',
          }, deps.selection);
          const thrown = failure('upstream-error', describeError(error));
          failedSource ??= provider.id;
          failoverCode ??= 'upstream-error';
          warn(`详情 ${section} ${provider.id}: ${thrown.ok === false ? thrown.message : ''}`);
          if (remembered === undefined) remembered = thrown;
          continue;
        }

        const at = now();
        const verdict = result.ok && section !== 'profile'
          ? validateDetailPayload(section, result.data)
          : true;
        const malformed = result.ok && verdict !== true;
        const sample: SceneSample = {
          at: started,
          ms: Math.max(0, at - started),
          outcome: malformed ? 'malformed' : result.ok && result.stale !== true ? 'ok' : 'error',
          ...(result.ok && result.stale === true && !malformed ? { stale: true as const } : {}),
          ...(malformed ? { code: 'malformed' } : result.ok ? {} : { code: result.code }),
        };
        noteDetailAttempt(
          section,
          provider.id,
          sample,
          deps.selection,
          malformed || result.ok || result.retryable !== true ? undefined : 1_000,
        );

        if (malformed) {
          const message = `详情 ${section} ${provider.id} 载荷校验失败：${verdict}`;
          warn(message);
          failedSource ??= provider.id;
          failoverCode ??= 'malformed';
          if (remembered === undefined) {
            remembered = failure('upstream-error', message, true);
          }
          continue;
        }

        if (result.ok === true) {
          if (MERGED_SECTIONS.has(section)) {
            merged.push({ provider, doc: result.data as ProfileDocument, asOf: result.asOf });
            continue;
          }
          noteDetailIncumbent(topic, provider.id, deps.selection);
          if (failedSource !== undefined && failedSource !== provider.id) {
            deps.selection?.failover?.(`detail:${section}`, failedSource, provider.id, failoverCode ?? 'error');
          }
          const response: DetailResponse<unknown> = {
            ok: true,
            section,
            source: { id: provider.id, label: provider.label },
            asOf: result.asOf,
            fetchedAt: now(),
            ...(result.stale === true ? { stale: true } : {}),
            data: result.data,
          };
          remember(section, cacheKey, response);
          return response;
        }

        const code: DetailErrorCode = result.code;
        const message = result.message.trim() !== '' ? result.message : `详情 ${section} ${provider.id} 读取失败。`;
        const failed = failure(code, message, result.retryable ?? retryableOf(code));
        warn(`详情 ${section} ${provider.id}: ${message}`);
        if (recordableFailure(code)) {
          failedSource ??= provider.id;
          failoverCode ??= code;
        }
        if (code === 'not-covered') lastNotCovered = failed;
        if (remembered === undefined && code !== 'not-covered' && code !== 'unavailable') remembered = failed;
      }

      if (merged.length > 0) {
        const primary = merged[0]!;
        const response: DetailResponse<unknown> = {
          ok: true,
          section,
          // 主来源就是优先级最高的那一个；其余来源的段落已并进 data。
          source: { id: primary.provider.id, label: primary.provider.label },
          // 数据点时刻取最新的一份：合并后任何一段更新都意味着整份新了。
          asOf: Math.max(...merged.map((one) => one.asOf)),
          fetchedAt: now(),
          data: mergeProfiles(merged),
        };
        remember(section, cacheKey, response);
        return response;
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
    const proxyUrl = await deps.proxyFor?.(hints).catch(() => undefined);
    const queryFor = async (provider: { id: string }): Promise<DetailQuery> => {
      if (query.credentials !== undefined) return query;
      if (!requiresApiKeyOf(provider) || deps.credentialsFor === undefined) return query;
      const credentials = await deps.credentialsFor(query.venue, hints, provider.id).catch(() => undefined);
      return credentials === undefined ? query : { ...query, credentials };
    };
    for (const provider of candidates) {
      try {
        const effective = await queryFor(provider);
        const handle = await provider.live!(
          section,
          effective,
          {
            fetchJson,
            now,
            warn,
            ...(effective.credentials === undefined ? {} : { credentials: effective.credentials }),
            ...(proxyUrl === undefined ? {} : { proxyUrl }),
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
