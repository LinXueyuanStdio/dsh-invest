/**
 * 动态分组：自然语言选股 + 宿主 LLM + 自选写入。
 *
 * host 半只做三件事：
 *  1. 列宿主已注册的模型（`ctx.llm`）；
 *  2. 从标的目录 + 报价服务构建**真实候选池**，让模型挑；
 *  3. 把挑中的 instrument 写回 `watchlist.json` 的同一个 group。
 *
 * 模型不能凭空创造标的：服务端只接受候选池里出现过的 instrumentId/code。候选池
 * 在 host 侧构建（`/dynamic/candidates` 只给弹窗看计数，`create|run` 内部用同一份）。
 * 自动更新由客户端在可见时调度（host 没有常驻 scheduler）。
 *
 * @module dsh-invest-watchlist/host/dynamic
 */

import type { DynamicSourceInfo, DynamicSourceLabel } from '../shared/dynamic.ts';
import { compileFilter, filterCandidates } from './filter.ts';
import type {
  WatchlistDocument,
  WatchlistDynamicGroup,
  WatchlistGroup,
  WatchlistHostService,
  WatchlistItem,
  WatchlistLabel,
  WatchlistScope,
} from 'dsh-invest/client/service';

/** 路由前缀（与核心 `/dsh-invest` 分开，插件可独立卸载）。 */
export const DYNAMIC_PREFIX = '/dsh-invest-watchlist';

/** 请求体上限（候选池远小于它）。 */
export const DYNAMIC_BODY_LIMIT = 1024 * 1024;

/** 候选池上限：一次选股最多把这么多标的交给模型/规则。 */
export const DYNAMIC_POOL_LIMIT = 1_000;

/** 模型 prompt 里的候选行上限（再多只是噪声）。 */
export const DYNAMIC_PROMPT_LIMIT = 600;

/** 一次最多写入的标的数。 */
export const DYNAMIC_SELECTION_LIMIT = 60;

/**
 * 没有批量报价切面的源，逐只读 bar 的预算。
 *
 * 目录本身可以全量读（本地 SQLite）；这里限制的是**报价**：没有 quote 切面时
 * 每个标的一次请求，全市场会把上游打穿。有 quote 切面的源按目录全量走，
 * 不受这个数限制。
 */
export const PER_INSTRUMENT_QUOTE_LIMIT = 600;

/** 一个源参与报价的目录行上限；防病态目录，不参与日常裁剪。 */
export const CATALOG_ROWS_MAX = 5_000;

/** 一次 `getQuotes` 的批量上限（核心 quoteBatch 是 500）。 */
export const QUOTE_BATCH = 500;

/** 模型信息。 */
export interface DynamicModelInfo {
  readonly provider: string;
  readonly id: string;
  readonly name: string;
}

/** 一个候选（真实行情 + 目录字段）。 */
export interface DynamicCandidate {
  readonly instrumentId: string;
  /** 目录里的行情来源；给了就不从 instrumentId 前缀推。 */
  readonly provider?: string;
  /** 规范市场键；同一 venue 的现货与永续可能共用 ticker。 */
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

/** 目录行（`ctx.investMarket.catalog()` 的结构类型）。 */
export interface CatalogRowLike {
  readonly ticker: string;
  readonly market?: string;
  readonly name?: string;
  readonly description?: string;
  readonly base?: string;
  readonly quote?: string;
  readonly status?: string;
  readonly assetClass?: string;
  readonly type?: string;
}

/** 目录读面。 */
export interface CatalogLike {
  rowsForVenue(venue: string): Promise<
    { readonly rows: readonly CatalogRowLike[]; readonly asOf: number } | undefined
  >;
  warm(venues: readonly string[]): void;
}

/** 一个源在候选池里的读数。 */
export interface CandidateSourceReport {
  readonly id: string;
  /** 目录里这个源的总行数（下市行也算）。 */
  readonly rows: number;
  /** 真正拿到行情的行数。 */
  readonly quoted: number;
  /** 目录行被报价预算截断时为 true。 */
  readonly truncated: boolean;
}

/** 一次候选池构建的结果。 */
export interface CandidateBuild {
  readonly candidates: readonly DynamicCandidate[];
  readonly sources: readonly CandidateSourceReport[];
  /** 目录还在建：这次没有数据，稍后重试。 */
  readonly warming: boolean;
}

/** 候选池请求。 */
export interface CandidateRequest {
  readonly sources: readonly string[];
  readonly limit?: number;
}

/** 候选池构建失败（可映射成路由错误码）。 */
export class DynamicCandidatesError extends Error {
  constructor(
    readonly code: 'catalog-unavailable' | 'catalog-warming' | 'quote-unavailable',
    message: string,
  ) {
    super(message);
    this.name = 'DynamicCandidatesError';
  }
}

/** 创建/运行请求。 */
export interface DynamicRunInput {
  readonly name?: string;
  readonly prompt: string;
  readonly provider: string;
  readonly model: string;
  readonly sources?: readonly string[];
  readonly autoRefresh: boolean;
  readonly intervalSec: number;
  readonly groupId?: string;
  readonly candidates: readonly DynamicCandidate[];
}

/** core `ctx.invest.sources()` 的一条记录（`PluginSourceInfo` 的结构类型）。 */
export interface SourceLike {
  readonly id: string;
  /** 双语原样传下去；折成一种语言是浏览器侧按 locale 的事。 */
  readonly label: DynamicSourceLabel;
  readonly description?: string;
  readonly builtin?: boolean;
  readonly dynamicScreen?: boolean;
  readonly assetClass?: string;
  readonly marketType?: string;
  readonly order?: number;
}

/** core `ctx.invest.sources()` 的最小切面。 */
export interface SourcesLike {
  list(): readonly SourceLike[];
}

/** host 半依赖。 */
export interface DynamicHostDeps {
  readonly service: WatchlistHostService;
  readonly llm?: LlmLike;
  readonly sources: SourcesLike;
  readonly sessions?: SessionsLike;
  readonly defaultModel?: { readonly provider: string; readonly model: string };
  /** 标的目录读面；目录服务晚于 `investMarket` 就绪，所以是 getter。 */
  readonly catalog?: () => CatalogLike | undefined;
  /** 这个 venue 有没有批量报价切面；缺省按逐只读 bar 处理。 */
  readonly quoteBatch?: (venue: string) => boolean;
  readonly warn?: (message: string) => void;
}

/** llm 服务的最小切面（结构类型，不依赖宿主包）。 */
export interface LlmLike {
  listProviders(): Array<{ id: string; name: string }>;
  listModels(provider: string): Promise<Array<{ provider?: string; id: string; name: string }>>;
  stream(options: Record<string, unknown>): AsyncIterable<Record<string, unknown>>;
}

/** sessions 服务的最小切面。 */
export interface SessionsLike {
  get(id: string): { header?: { cwd?: unknown } } | undefined;
}

/** 请求/响应面。 */
export interface DynamicRequestLike {
  readonly url?: string;
  readonly method?: string;
  readonly headers?: Record<string, string | string[] | undefined>;
  readonly socket?: { readonly remoteAddress?: string };
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
  destroy?(): void;
}

export interface DynamicResponseLike {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

/** 作用域解析失败。 */
export class DynamicScopeError extends Error {}

/** 只允许本机。 */
export function isLoopback(req: DynamicRequestLike): boolean {
  const address = req.socket?.remoteAddress ?? '';
  return address === '127.0.0.1' || address === '::1'
    || address === '::ffff:127.0.0.1' || address === '::ffff:7f00:1';
}

/** 发 JSON。 */
function send(res: DynamicResponseLike, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

/** 读 body（带硬上限）。 */
async function readBody(req: DynamicRequestLike): Promise<string | undefined> {
  if (typeof req.on !== 'function') return undefined;
  const on = req.on.bind(req);
  return new Promise((resolve) => {
    let size = 0;
    let done = false;
    const chunks: Uint8Array[] = [];
    const finish = (value: string | undefined): void => {
      if (done) return;
      done = true;
      resolve(value);
    };
    on('data', (chunk: unknown) => {
      const bytes = chunk instanceof Uint8Array
        ? chunk
        : new TextEncoder().encode(typeof chunk === 'string' ? chunk : String(chunk));
      size += bytes.byteLength;
      if (size > DYNAMIC_BODY_LIMIT) { finish(undefined); return; }
      chunks.push(bytes);
    });
    on('end', () => {
      const merged = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
      finish(new TextDecoder().decode(merged));
    });
    on('error', () => finish(undefined));
    on('aborted', () => finish(undefined));
  });
}

/** 从 header 取第一个值。 */
function headerOf(req: DynamicRequestLike, name: string): string | undefined {
  const raw = req.headers?.[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** 由 session 解析 scope；`?scope=global` 走全局。 */
export function scopeFor(req: DynamicRequestLike, sessions: SessionsLike | undefined): WatchlistScope {
  const url = new URL(req.url ?? '/', 'http://dsh-invest.local');
  if (url.searchParams.get('scope') === 'global') return { kind: 'global' };
  const sessionId = headerOf(req, 'x-dsh-invest-session');
  if (sessionId === undefined) throw new DynamicScopeError('缺少 x-dsh-invest-session');
  const session = sessions?.get(sessionId);
  const cwd = session?.header?.cwd;
  if (typeof cwd !== 'string' || cwd.trim() === '') throw new DynamicScopeError('会话没有工作区 cwd');
  return { kind: 'workspace', workspace: cwd };
}

/** 非空字符串字段；其它形状一律当没给。 */
function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** 校验动态 group 输入。 */
function normalizeInput(raw: unknown, allowed: readonly string[]): { input: DynamicRunInput } | { error: string } {
  if (typeof raw !== 'object' || raw === null) return { error: '请求体必须是对象' };
  const body = raw as Record<string, unknown>;
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (prompt === '' || prompt.length > 4_000) return { error: 'prompt 不能为空且不超过 4000 字符' };
  const provider = typeof body.provider === 'string' ? body.provider.trim() : '';
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  if (provider === '' || model === '') return { error: 'provider/model 不能为空' };
  if (allowed.length === 0) return { error: '没有可用的动态数据源' };
  // 没有默认数据源:历史分组缺 sources 时由客户端显示空态并让用户重选。
  if (!Array.isArray(body.sources) || body.sources.length === 0 || body.sources.length > 8) {
    return { error: 'sources 必须是 1..8 个数据源' };
  }
  if (body.sources.some((one) => typeof one !== 'string' || !allowed.includes(one))) {
    return { error: 'sources 包含未注册或不支持动态选股的数据源' };
  }
  const sources = [...new Set(body.sources as string[])];
  if (typeof body.autoRefresh !== 'boolean') return { error: 'autoRefresh 必须是布尔值' };
  const intervalSec = typeof body.intervalSec === 'number' && Number.isFinite(body.intervalSec)
    ? Math.floor(body.intervalSec)
    : Number.NaN;
  if (!Number.isFinite(intervalSec) || intervalSec < 60 || intervalSec > 30 * 86_400) {
    return { error: 'intervalSec 必须在 60 秒到 30 天之间' };
  }
  if (body.candidates !== undefined && !Array.isArray(body.candidates)) {
    return { error: 'candidates 必须是数组' };
  }
  /** 同一个 instrumentId 只接受一次；规则模式不会再落成两条同 id 的 membership。 */
  const seen = new Set<string>();
  const candidates = (Array.isArray(body.candidates) ? body.candidates : [])
    .flatMap((entry): DynamicCandidate[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const item = entry as Record<string, unknown>;
    const instrumentId = textOf(item.instrumentId) ?? '';
    if (instrumentId === '' || seen.has(instrumentId)) return [];
    seen.add(instrumentId);
    const provider = textOf(item.provider);
    const market = textOf(item.market);
    const code = textOf(item.code);
    const name = textOf(item.name);
    const base = textOf(item.base);
    const quote = textOf(item.quote);
    const status = textOf(item.status);
    const assetClass = textOf(item.assetClass);
    const type = textOf(item.type);
    return [{
      instrumentId,
      ...(provider === undefined ? {} : { provider }),
      ...(market === undefined ? {} : { market }),
      ...(code === undefined ? {} : { code }),
      ...(name === undefined ? {} : { name }),
      ...(base === undefined ? {} : { base }),
      ...(quote === undefined ? {} : { quote }),
      ...(status === undefined ? {} : { status }),
      ...(assetClass === undefined ? {} : { assetClass }),
      ...(type === undefined ? {} : { type }),
      ...(typeof item.price === 'number' && Number.isFinite(item.price) ? { price: item.price } : {}),
      ...(typeof item.pct === 'number' && Number.isFinite(item.pct) ? { pct: item.pct } : {}),
      ...(typeof item.amount === 'number' && Number.isFinite(item.amount) ? { amount: item.amount } : {}),
    }];
  }).slice(0, DYNAMIC_POOL_LIMIT);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const groupId = typeof body.groupId === 'string' ? body.groupId.trim() : undefined;
  return {
    input: {
      ...(name === '' ? {} : { name }),
      prompt,
      provider,
      model,
      sources,
      autoRefresh: body.autoRefresh,
      intervalSec,
      ...(groupId === undefined || groupId === '' ? {} : { groupId }),
      candidates,
    },
  };
}

/** 解析模型回复里的 JSON。 */
function selectionOf(
  text: string,
  candidates: readonly DynamicCandidate[],
  forceMode?: 'model' | 'rules',
): {
  mode: 'model' | 'rules';
  instruments: string[];
  filter?: string;
  screenPrompt?: string;
  name?: string;
  rationale?: string;
} {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('模型没有返回 JSON');
  let parsed: unknown;
  try { parsed = JSON.parse(cleaned.slice(start, end + 1)); } catch { throw new Error('模型返回的 JSON 无法解析'); }
  const record = parsed as Record<string, unknown>;
  const name = typeof record.name === 'string'
    ? record.name.replace(/\s+/g, ' ').trim().slice(0, 32)
    : '';
  const rationale = typeof record.reason === 'string' ? record.reason.slice(0, 1_000) : undefined;
  const screenPrompt = typeof record.prompt === 'string' && record.prompt.trim() !== ''
    ? record.prompt.replace(/\s+/g, ' ').trim().slice(0, 2_000)
    : undefined;
  const rawSymbols = Array.isArray(record.symbols) ? record.symbols : [];
  const byId = new Map(candidates.map((candidate) => [candidate.instrumentId, candidate]));
  const byCode = new Map(candidates.flatMap((candidate) =>
    candidate.code === undefined ? [] : [[candidate.code.toUpperCase(), candidate] as const]));
  const symbols: string[] = [];
  for (const value of rawSymbols) {
    if (typeof value !== 'string') continue;
    const candidate = byId.get(value) ?? byCode.get(value.toUpperCase());
    if (candidate !== undefined && !symbols.includes(candidate.instrumentId)) {
      symbols.push(candidate.instrumentId);
    }
  }
  const rawFilter = typeof record.filter === 'string' ? record.filter.trim() : '';
  const requested = forceMode ?? (record.strategy === 'rules' || record.strategy === 'model'
    ? record.strategy
    : rawFilter !== '' && symbols.length === 0 ? 'rules' : 'model');
  if (requested === 'rules') {
    if (rawFilter === '') throw new Error('模型选择了 rules 但没有返回 filter');
    let instruments: string[];
    try {
      instruments = filterCandidates(rawFilter, candidates).map((candidate) => candidate.instrumentId);
    } catch (error) {
      throw new Error(`模型返回的过滤条件无效:${error instanceof Error ? error.message : String(error)}`);
    }
    return {
      mode: 'rules',
      instruments: instruments.slice(0, DYNAMIC_SELECTION_LIMIT),
      filter: rawFilter,
      ...(screenPrompt === undefined ? {} : { screenPrompt }),
      ...(name === '' ? {} : { name }),
      ...(rationale === undefined ? {} : { rationale }),
    };
  }
  return {
    mode: 'model',
    instruments: symbols.slice(0, DYNAMIC_SELECTION_LIMIT),
    ...(screenPrompt === undefined ? {} : { screenPrompt }),
    ...(name === '' ? {} : { name }),
    ...(rationale === undefined ? {} : { rationale }),
  };
}

/** 让宿主模型跑一次选股；由模型在 rules/model 之间二选一。 */
export async function runSelection(
  llm: LlmLike,
  input: DynamicRunInput,
  forceMode?: 'model' | 'rules',
): Promise<{
  mode: 'model' | 'rules';
  instruments: string[];
  filter?: string;
  screenPrompt?: string;
  name?: string;
  rationale?: string;
}> {
  const rows = input.candidates.slice(0, DYNAMIC_PROMPT_LIMIT).map((candidate) => ({
    id: candidate.instrumentId,
    code: candidate.code,
    name: candidate.name,
    market: candidate.market,
    price: candidate.price,
    pct: candidate.pct,
    amount: candidate.amount,
  }));
  const system = [
    'You are a watchlist screener. Choose ONE strategy in the same JSON response.',
    'Use "rules" when the user query is a deterministic condition over fields price, pct, amount, code, name, market, base, quote, status, assetClass, type; then provide a restricted filter expression.',
    'Use "model" when the query needs semantic judgement over the candidate list; then provide symbols.',
    'Filter grammar: comparisons > >= < <= == !=, logical && || !, parentheses, number/string literals. No functions, property access or assignment.',
    'status is one of trading, halted, delisted, unknown; assetClass examples: crypto, equity, etf, index, future, fx.',
    'Never invent a symbol. For strategy "model", pick only from CANDIDATES.',
    'Return strictly JSON: {"name":"short group name","strategy":"rules"|"model","filter":"pct > 2 && amount > 50000000","prompt":"refined screening prompt for model strategy","symbols":["<instrumentId>"],"reason":"short rationale"}.',
    'Omit filter for model or symbols for rules if unused. Name must be concise (2-8 words) in the user language.',
    forceMode === 'model' ? 'This group refreshes in model mode: return strategy "model", a refined prompt and symbols.' : '',
    forceMode === 'rules' ? 'This group refreshes in rules mode: return strategy "rules" and a valid filter.' : '',
  ].filter(Boolean).join(' ');
  const user = `USER QUERY:\n${input.prompt}\n\nCANDIDATES:\n${JSON.stringify(rows)}`;
  let text = '';
  for await (const chunk of llm.stream({
    provider: input.provider,
    model: input.model,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
    temperature: 0.2,
    maxTokens: 1_200,
  })) {
    if (chunk['type'] === 'text-delta' && typeof chunk['text'] === 'string') text += chunk['text'];
    if (chunk['type'] === 'finish') {
      const reason = chunk['reason'] as { kind?: string; failure?: { message?: string } } | undefined;
      if (reason?.kind === 'error' || reason?.kind === 'aborted') {
        throw new Error(reason.failure?.message ?? `模型结束:${reason.kind}`);
      }
    }
  }
  return selectionOf(text, input.candidates, forceMode);
}

/** 模型目录缓存。 */
let modelCache: { at: number; models: DynamicModelInfo[] } | undefined;

/** 列模型。 */
export async function listModels(llm: LlmLike | undefined): Promise<DynamicModelInfo[]> {
  if (llm === undefined) return [];
  if (modelCache !== undefined && Date.now() - modelCache.at < 60_000) return modelCache.models;
  const providers = llm.listProviders();
  const models: DynamicModelInfo[] = [];
  for (const provider of providers) {
    try {
      const list = await llm.listModels(provider.id);
      for (const model of list) {
        models.push({
          provider: model.provider ?? provider.id,
          id: model.id,
          name: model.name,
        });
      }
    } catch {
      /* 某个 provider 没配好：继续列其它模型 */
    }
  }
  if (models.length > 0) modelCache = { at: Date.now(), models };
  return models;
}

/** 生成稳定 group id。 */
export function dynamicGroupId(now: number): string {
  return `g-dyn-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** 替换 group 的 items（只动这个 group）。 */
export function replaceGroupItems(
  document: WatchlistDocument,
  groupId: string,
  instrumentIds: readonly string[],
  now: number,
  providerOf?: ReadonlyMap<string, string>,
  tickerOf?: ReadonlyMap<string, string>,
  marketOf?: ReadonlyMap<string, string>,
): WatchlistItem[] {
  const kept = document.items.filter((item) => item.groupId !== groupId);
  const added: WatchlistItem[] = instrumentIds.map((instrumentId, index) => {
    /*
     * 结构只从筛选结果来。没有命中就不写 provider/ticker/market：核心在读取文档时
     * 会按 instrumentId 补齐（子插件拿不到核心解析器，也不该自己发明一种拆法）。
     */
    const provider = providerOf?.get(instrumentId) ?? '';
    const market = marketOf?.get(instrumentId);
    return {
      id: `m-dyn-${now.toString(36)}-${index}`,
      instrumentId: instrumentId as never,
      ...(provider === '' ? {} : { provider }),
      ...(tickerOf?.get(instrumentId) === undefined ? {} : { ticker: tickerOf.get(instrumentId) }),
      ...(market === undefined || market === '' ? {} : { market }),
      groupId,
      order: index,
      addedAt: now,
      origin: 'dynamic',
    };
  });
  return [...kept, ...added];
}

/** 生成动态 group。 */
export function dynamicGroup(
  id: string,
  name: string,
  order: number,
  input: DynamicRunInput,
  patch: Partial<WatchlistDynamicGroup> = {},
): WatchlistGroup {
  return {
    id,
    name,
    parentId: null,
    order,
    color: 'accent',
    dynamic: {
      prompt: input.prompt,
      provider: input.provider,
      model: input.model,
      sources: input.sources ?? [],
      mode: 'model',
      autoRefresh: input.autoRefresh,
      intervalSec: input.intervalSec,
      ...patch,
    },
  };
}

/** 按核心 `quoteBatch` 上限切块。 */
function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

/**
 * 从标的目录 + 真实行情构建候选池（host 侧）。
 *
 * 目录是本地 SQLite，按 venue 全量读；报价才是有成本的那一步：
 *  - 有批量报价切面的源：全量参与，按成交额取前 {@link DYNAMIC_POOL_LIMIT}；
 *  - 没有批量面的源：最多报价 {@link PER_INSTRUMENT_QUOTE_LIMIT} 行，其余标
 *    `truncated`，不假装自己看过全市场。
 *
 * 目录还没建好（所有选中源都零行）时排一次后台刷新并返回 `warming`；调用方
 * 不要把它当成「这个市场没有标的」。
 * @param deps - 宿主依赖。
 * @param scope - workspace/global。
 * @param request - 源与结果上限。
 * @returns 候选与每个源的读数。
 */
export async function buildCandidates(
  deps: DynamicHostDeps,
  scope: WatchlistScope,
  request: CandidateRequest,
): Promise<CandidateBuild> {
  const catalog = deps.catalog?.();
  if (catalog === undefined) {
    throw new DynamicCandidatesError('catalog-unavailable', '这个宿主没有标的目录');
  }
  const sources = [...new Set(request.sources.map((one) => one.trim()).filter((one) => one !== ''))];
  if (sources.length === 0) {
    throw new DynamicCandidatesError('catalog-unavailable', '没有选择数据源');
  }
  const reports: CandidateSourceReport[] = [];
  const rowsById = new Map<string, { readonly source: string; readonly row: CatalogRowLike }>();
  let missing = 0;
  for (const source of sources) {
    let rows: readonly CatalogRowLike[] | undefined;
    try {
      rows = (await catalog.rowsForVenue(source))?.rows;
    } catch (error) {
      deps.warn?.(`目录读取失败(${source}):${error instanceof Error ? error.message : String(error)}`);
      rows = undefined;
    }
    if (rows === undefined || rows.length === 0) {
      reports.push({ id: source, rows: 0, quoted: 0, truncated: false });
      missing += 1;
      continue;
    }
    const batch = deps.quoteBatch?.(source) === true;
    const cap = batch ? CATALOG_ROWS_MAX : PER_INSTRUMENT_QUOTE_LIMIT;
    const kept = rows.filter((row) => row.status !== 'delisted');
    const truncated = kept.length > cap;
    const visible = truncated ? kept.slice(0, cap) : kept;
    reports.push({ id: source, rows: rows.length, quoted: 0, truncated });
    for (const row of visible) {
      const ticker = row.ticker.trim();
      if (ticker === '') continue;
      const id = `${source}:${ticker}`;
      if (!rowsById.has(id)) rowsById.set(id, { source, row });
    }
  }
  if (missing === sources.length) {
    catalog.warm(sources);
    return { candidates: [], sources: reports, warming: true };
  }
  const quotes = new Map<string, { readonly name?: string; readonly price: number; readonly pct: number; readonly amount?: number }>();
  let quoteError: string | undefined;
  for (const batch of chunks([...rowsById.keys()], QUOTE_BATCH)) {
    const result = await deps.service.getQuotes(scope, batch as never);
    if (!result.ok) {
      quoteError = result.message ?? result.code;
      continue;
    }
    for (const quote of result.quotes) {
      quotes.set(String(quote.instrumentId), {
        ...(quote.name === undefined ? {} : { name: quote.name }),
        price: quote.price,
        pct: quote.pct,
        ...(quote.amount === undefined ? {} : { amount: quote.amount }),
      });
    }
  }
  const quotedBySource = new Map<string, number>();
  const candidates: DynamicCandidate[] = [];
  for (const [id, { source, row }] of rowsById) {
    const quote = quotes.get(id);
    if (quote === undefined) continue;
    quotedBySource.set(source, (quotedBySource.get(source) ?? 0) + 1);
    const ticker = row.ticker.trim();
    candidates.push({
      instrumentId: id,
      provider: source,
      ...(row.market === undefined ? {} : { market: row.market }),
      code: ticker,
      name: quote.name ?? row.name ?? row.description ?? row.base ?? ticker,
      ...(row.base === undefined ? {} : { base: row.base }),
      ...(row.quote === undefined ? {} : { quote: row.quote }),
      status: row.status ?? 'unknown',
      ...(row.assetClass === undefined ? {} : { assetClass: row.assetClass }),
      ...(row.type === undefined ? {} : { type: row.type }),
      price: quote.price,
      pct: quote.pct,
      ...(quote.amount === undefined ? {} : { amount: quote.amount }),
    });
  }
  if (candidates.length === 0) {
    throw new DynamicCandidatesError('quote-unavailable', quoteError ?? '候选池没有可用行情');
  }
  const limit = Math.min(DYNAMIC_POOL_LIMIT, Math.max(1, Math.trunc(request.limit ?? DYNAMIC_POOL_LIMIT)));
  return {
    candidates: candidates.sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)).slice(0, limit),
    sources: reports.map((report) => ({ ...report, quoted: quotedBySource.get(report.id) ?? 0 })),
    warming: false,
  };
}

/** 运行一次并写回 group。 */
export async function runDynamic(
  deps: DynamicHostDeps,
  scope: WatchlistScope,
  input: DynamicRunInput,
  existingGroupId?: string,
): Promise<{ document: WatchlistDocument; groupId: string }> {
  const read = await deps.service.get(scope);
  if (!read.ok) throw new Error(read.message ?? read.code);
  const document = read.document;
  const now = Date.now();
  const groupId = existingGroupId ?? input.groupId ?? dynamicGroupId(now);
  const existing = document.groups.find((group) => group.id === groupId);
  if (existingGroupId !== undefined && existing === undefined) throw new Error('动态分组不存在');
  const baseGroup = existing ?? dynamicGroup(
    groupId,
    input.name ?? input.prompt.slice(0, 28),
    document.groups.length,
    input,
  );
  const running: WatchlistGroup = {
    ...baseGroup,
    dynamic: {
      ...(baseGroup.dynamic ?? {
        prompt: input.prompt,
        provider: input.provider,
        model: input.model,
        autoRefresh: input.autoRefresh,
        intervalSec: input.intervalSec,
      }),
      prompt: input.prompt,
      provider: input.provider,
      model: input.model,
      sources: input.sources ?? [],
      mode: existing?.dynamic?.mode ?? 'model',
      autoRefresh: input.autoRefresh,
      intervalSec: input.intervalSec,
      lastRunAt: now,
      lastStatus: 'running',
    },
  };
  try {
    const candidates = input.candidates.length > 0
      ? input.candidates
      : (await buildCandidates(deps, scope, { sources: input.sources ?? [] })).candidates;
    if (candidates.length === 0) {
      throw new DynamicCandidatesError('catalog-warming', '标的目录正在建立，请稍后重试');
    }
    const storedMode = existing?.dynamic?.mode;
    const effectivePrompt = existing?.dynamic?.screenPrompt ?? input.prompt;
    let selection: Awaited<ReturnType<typeof runSelection>>;
    if (storedMode === 'rules') {
      const filter = existing?.dynamic?.filter;
      if (filter !== undefined && filter.trim() !== '') {
        selection = {
          mode: 'rules',
          instruments: filterCandidates(filter, candidates).map((candidate) => candidate.instrumentId),
          filter,
          rationale: existing?.dynamic?.rationale,
        };
      } else {
        if (deps.llm === undefined) throw new Error('宿主没有可用的 llm 服务');
        selection = await runSelection(deps.llm, { ...input, candidates, prompt: effectivePrompt }, 'rules');
      }
    } else {
      if (deps.llm === undefined) throw new Error('宿主没有可用的 llm 服务');
      // 创建时由模型决定 mode;已有 model 分组强制继续 model。
      selection = await runSelection(
        deps.llm,
        { ...input, candidates, prompt: effectivePrompt },
        storedMode === 'model' ? 'model' : undefined,
      );
    }
    const { lastError: _previousError, ...dynamicBase } = running.dynamic!;
    const generatedName = existing === undefined && (input.name === undefined || input.name.trim() === '')
      ? selection.name
      : undefined;
    const completed: WatchlistGroup = {
      ...running,
      ...(generatedName === undefined ? {} : { name: generatedName }),
      dynamic: {
        ...dynamicBase,
        mode: selection.mode,
        ...(selection.filter === undefined ? {} : { filter: selection.filter }),
        ...(selection.screenPrompt === undefined ? {} : { screenPrompt: selection.screenPrompt }),
        lastStatus: 'ok',
        lastRunAt: Date.now(),
        ...(selection.rationale === undefined ? {} : { rationale: selection.rationale }),
      },
    };
    const providerById = new Map(candidates.flatMap((candidate) =>
      candidate.provider === undefined ? [] : [[candidate.instrumentId, candidate.provider] as const]));
    const tickerById = new Map(candidates.flatMap((candidate) =>
      candidate.code === undefined ? [] : [[candidate.instrumentId, candidate.code] as const]));
    const marketById = new Map(candidates.flatMap((candidate) =>
      candidate.market === undefined ? [] : [[candidate.instrumentId, candidate.market] as const]));
    const nameById = new Map(candidates.flatMap((candidate) => {
      const name = candidate.name?.trim() ?? '';
      return name === '' ? [] : [[candidate.instrumentId, name] as const];
    }));
    let baseDocument = document;
    let baseRevision = document.revision;
    for (let attempt = 0; ; attempt += 1) {
      // 每次重试都基于**最新文档**重建:只替换目标分组,不覆盖其它分组的新增。
      const groups = existing === undefined
        ? [...baseDocument.groups, completed]
        : baseDocument.groups.map((group) => group.id === groupId ? completed : group);
      const now = Date.now();
      const items = replaceGroupItems(baseDocument, groupId, selection.instruments, now, providerById, tickerById, marketById);
      /*
       * 动态分组直接换 items，不走 add 操作；名字同样要在写入选中的那一刻存下来，
       * 否则首屏只剩代码。
       */
      const labels: Record<string, WatchlistLabel> = { ...(baseDocument.labels ?? {}) };
      let labelsChanged = false;
      for (const item of items) {
        if (item.groupId !== groupId) continue;
        const id = String(item.instrumentId);
        const name = nameById.get(id);
        const code = item.ticker?.trim() ?? '';
        if (name === undefined || code === '' || name === code) continue;
        labels[id] = {
          code,
          name,
          ...(item.provider === undefined ? {} : { market: item.provider.toUpperCase() }),
          updatedAt: item.addedAt,
        };
        labelsChanged = true;
      }
      const commit = await deps.service.commit(scope, [{
        kind: 'patch',
        patch: { groups, items, ...(labelsChanged ? { labels } : {}) },
      }], baseRevision);
      if (commit.ok) return { document: commit.document, groupId };
      if (commit.code !== 'stale-revision' || attempt >= 2) throw new Error(commit.message ?? commit.code);
      const fresh = await deps.service.get(scope);
      if (!fresh.ok) throw new Error(fresh.message ?? fresh.code);
      baseDocument = fresh.document;
      baseRevision = fresh.document.revision;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failed: WatchlistGroup = {
      ...running,
      dynamic: {
        ...running.dynamic!,
        lastStatus: 'error',
        lastRunAt: Date.now(),
        lastError: message.slice(0, 1_000),
      },
    };
    // 新建失败不落一个空 group：用户看到的是「创建失败」，不是一条坏的分组。
    if (existing !== undefined) {
      const groups = document.groups.map((group) => group.id === groupId ? failed : group);
      const commit = await deps.service.commit(scope, [{ kind: 'patch', patch: { groups } }], document.revision);
      if (!commit.ok) deps.warn?.(`动态分组失败状态未写入:${commit.message}`);
    }
    throw error;
  }
}

/** 列出可被动态分组使用的数据源（来自 core registry）。 */
export function dynamicSources(sources: SourcesLike): DynamicSourceInfo[] {
  return sources.list()
    .filter((source) => source.dynamicScreen === true)
    // 排序与展示语言无关：按 `order`，再按中文名（与旧行为同一个稳定序）。
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.label.zh.localeCompare(b.label.zh))
    .map((source) => ({
      id: source.id,
      label: source.label,
      ...(source.description === undefined ? {} : { description: source.description }),
      ...(source.assetClass === undefined ? {} : { assetClass: source.assetClass }),
      ...(source.marketType === undefined ? {} : { marketType: source.marketType }),
    }));
}

/** 校验候选池请求。 */
function normalizeCandidateRequest(
  raw: unknown,
  allowed: readonly string[],
): { request: CandidateRequest } | { error: string } {
  if (typeof raw !== 'object' || raw === null) return { error: '请求体必须是对象' };
  const body = raw as Record<string, unknown>;
  if (!Array.isArray(body.sources) || body.sources.length === 0 || body.sources.length > 8) {
    return { error: 'sources 必须是 1..8 个数据源' };
  }
  if (body.sources.some((one) => typeof one !== 'string' || !allowed.includes(one))) {
    return { error: 'sources 包含未注册或不支持动态选股的数据源' };
  }
  const limit = typeof body.limit === 'number' && Number.isFinite(body.limit)
    ? Math.floor(body.limit)
    : undefined;
  if (limit !== undefined && (limit < 1 || limit > DYNAMIC_POOL_LIMIT)) {
    return { error: `limit 必须在 1..${String(DYNAMIC_POOL_LIMIT)}` };
  }
  return {
    request: {
      sources: [...new Set(body.sources as string[])],
      ...(limit === undefined ? {} : { limit }),
    },
  };
}

/** 候选池/选股失败的统一错误面。 */
function sendDynamicError(res: DynamicResponseLike, error: unknown): void {
  if (error instanceof DynamicCandidatesError) {
    send(res, 503, { code: error.code, message: error.message });
    return;
  }
  send(res, 502, { code: 'dynamic-failed', message: error instanceof Error ? error.message : String(error) });
}

/** 路由处理。 */
export async function handleDynamicRoute(
  req: DynamicRequestLike,
  res: DynamicResponseLike,
  deps: DynamicHostDeps,
): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://dsh-invest.local');
  if (!url.pathname.startsWith(`${DYNAMIC_PREFIX}/dynamic/`)) return false;
  if (!isLoopback(req)) { send(res, 403, { code: 'forbidden', message: '动态分组路由只允许本机访问。' }); return true; }
  const method = (req.method ?? 'GET').toUpperCase();
  const route = url.pathname.slice(`${DYNAMIC_PREFIX}/dynamic/`.length);
  if (route === 'sources') {
    if (method !== 'GET') { send(res, 405, { code: 'method-not-allowed' }); return true; }
    send(res, 200, { sources: dynamicSources(deps.sources) });
    return true;
  }
  if (route === 'models') {
    if (method !== 'GET') { send(res, 405, { code: 'method-not-allowed' }); return true; }
    const models = await listModels(deps.llm);
    const preferred = deps.defaultModel;
    send(res, 200, {
      models,
      ...(preferred === undefined ? {} : {
        default: { provider: preferred.provider, id: preferred.model },
      }),
    });
    return true;
  }
  if (route !== 'candidates' && route !== 'create' && route !== 'run') {
    send(res, 404, { code: 'not-found' });
    return true;
  }
  if (method !== 'POST') { send(res, 405, { code: 'method-not-allowed' }); return true; }
  const text = await readBody(req);
  if (text === undefined) { send(res, 413, { code: 'too-large' }); return true; }
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { send(res, 400, { code: 'bad-json' }); return true; }
  const allowed = dynamicSources(deps.sources).map((source) => source.id);
  let scope: WatchlistScope;
  try { scope = scopeFor(req, deps.sessions); } catch (error) {
    send(res, 400, { code: 'bad-scope', message: error instanceof Error ? error.message : String(error) });
    return true;
  }
  if (route === 'candidates') {
    const parsed = normalizeCandidateRequest(raw, allowed);
    if ('error' in parsed) { send(res, 400, { code: 'bad-args', message: parsed.error }); return true; }
    try {
      send(res, 200, await buildCandidates(deps, scope, parsed.request));
    } catch (error) {
      sendDynamicError(res, error);
    }
    return true;
  }
  const parsed = normalizeInput(raw, allowed);
  if ('error' in parsed) { send(res, 400, { code: 'bad-args', message: parsed.error }); return true; }
  try {
    const result = await runDynamic(deps, scope, parsed.input, route === 'run' ? parsed.input.groupId : undefined);
    send(res, 200, result);
  } catch (error) {
    sendDynamicError(res, error);
  }
  return true;
}
