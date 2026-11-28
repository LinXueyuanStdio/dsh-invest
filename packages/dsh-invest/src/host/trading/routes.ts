/**
 * 交易 HTTP 面：人类页面用的账户/Strategy/Executor Session/订单入口。
 *
 * 只接受 loopback（路由器最前面已经判过一次），不接受凭据值，不返回 journal
 * 全量。动作名保持与 host 动作一致，UI 与 agent 看到的是同一套运行时。
 *
 * @module dsh-invest/host/trading/routes
 */
import { kindOfExecutor, kindOfExecutorId } from './execution-kind.ts';
import { parseExecutorId } from '../../shared/trading/executor-id.ts';

import { randomUUID } from 'node:crypto';
import { accountIdOfExecutorSession, normalizeRiskLimits, parseAccount, parseAllocation, parseExecutionInput, parseStrategy, parseOrderIntent, type Allocation, type OrderIntent, type TradingAccount } from '../../shared/trading/index.ts';
import { ORDER_ENTRY_TYPES } from '../../shared/trading/index.ts';
import type { ApprovalOrder } from './approval-queue.ts';
import { modeOfExecutorId } from './executors.ts';
import { RECONCILE_POLICIES } from './reconcile-policy.ts';
import type { TradingRuntime } from './runtime.ts';
import { LOCALE_HEADER, SESSION_HEADER } from '../../shared/session.ts';
import { setApprovalLocale } from './approval-locale.ts';
import { probeEgressIp } from './egress.ts';
import { createEgressFetch, type EgressFetch, type EgressResponse } from '../feed/egress.ts';
import { parseProxyUrl } from '../feed/proxy.ts';
import type { ProxySettings } from '../../shared/settings.ts';
import { ExchangeError, type ExchangeService } from './exchanges.ts';
import type { LakeRouteDeps } from '../lake/routes.ts';
import { parseSeriesId } from '../lake/paths.ts';
import type { PluginSourceInfo } from '../../shared/sources.ts';

/** 请求最小面。 */
interface TradingRequest {
  readonly method?: string;
  readonly url?: string;
  readonly headers?: Record<string, string | string[] | undefined>;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
  destroy?(): void;
}

/** 响应最小面。 */
interface TradingResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

/** 读 body 的结果。 */
type Body = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly message: string };

const MAX_BODY = 1024 * 1024;

/** 取调用方会话。 */
function credentialsOf(raw: Record<string, unknown>): Record<string, string> | undefined {
  const value = raw['credentials'];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

function sessionOf(req: TradingRequest): string | undefined {
  const raw = req.headers?.[SESSION_HEADER];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** 写 JSON。 */
function send(res: TradingResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body, null, 2));
}

/** 读 JSON body。 */
function readJson(req: TradingRequest): Promise<Body> {
  const on = typeof req.on === 'function' ? req.on.bind(req) : undefined;
  if (on === undefined) return Promise.resolve({ ok: false, message: 'request body is unreadable' });
  return new Promise((resolve) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    let done = false;
    const finish = (body: Body): void => {
      if (done) return;
      done = true;
      resolve(body);
    };
    on('data', (chunk) => {
      const bytes = chunk instanceof Uint8Array ? chunk : new TextEncoder().encode(String(chunk));
      size += bytes.byteLength;
      if (size > MAX_BODY) {
        finish({ ok: false, message: 'payload too large' });
        req.destroy?.();
        return;
      }
      chunks.push(bytes);
    });
    on('end', () => {
      const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
      const text = new TextDecoder().decode(merged);
      try {
        finish({ ok: true, value: JSON.parse(text) });
      } catch {
        finish({ ok: false, message: 'body is not valid JSON' });
      }
    });
    on('error', () => finish({ ok: false, message: 'request body failed' }));
  });
}

/** 错误状态码。 */
/** 审批重放必须和人类批准的那张单完全一致。 */
export function approvalMatches(approved: ApprovalOrder, intent: OrderIntent, executorSessionId: string): boolean {
  const approvedType = approved.type ?? 'limit';
  const approvedPrice = approvedType === 'market' ? approved.referencePrice : approved.limitPrice;
  const requestedPrice = intent.type === 'market' ? intent.referencePrice : intent.limitPrice;
  return approved.executorSessionId === executorSessionId
    && approved.instrumentId === intent.instrumentId
    && approved.side === intent.side
    && approved.qty === intent.qty
    && approvedType === intent.type
    && approvedPrice === requestedPrice
    && approved.stopPrice === intent.stopPrice
    && approved.stopKind === intent.stopKind
    && approved.timeInForce === intent.timeInForce
    && (approved.postOnly === true) === (intent.postOnly === true)
    && approved.trailingStop?.percent === intent.trailingStop?.percent
    && approved.trailingStop?.activationPrice === intent.trailingStop?.activationPrice;
}

function statusOf(code: string): number {
  if (code === 'session-not-found' || code === 'account-not-found' || code === 'strategy-not-found' || code === 'unknown-not-found') return 404;
  if (code === 'stale-revision' || code === 'session-active' || code === 'slug-taken' || code === 'session-not-running' || code === 'strategy-unattached'
    || code === 'position-open' || code === 'account-in-use' || code === 'strategy-in-use' || code === 'strategy-has-sessions') return 409;
  if (code === 'approval-rejected' || code === 'approval-unavailable') return 403;
  if (code === 'bad-args' || code === 'body is not valid JSON' || code === 'payload too large'
    || code === 'mode-mismatch'
    || code === 'market-not-allowed-live' || code === 'market-not-supported' || code === 'market-reference-out-of-band'
    || code === 'order-type-not-supported' || code === 'post-only-not-supported' || code === 'post-only-requires-limit'
    || code === 'tif-not-supported') return 400;
  if (code === 'risk-rule-missing') return 409;
  if (code === 'protective-not-found') return 404;
  if (code.startsWith('protective-')) return 400;
  return 500;
}

/** 从错误里取码/句子。 */
function errorOf(error: unknown): { code: string; message: string } {
  if (error instanceof Error) {
    const [code] = error.message.split(':', 1);
    return { code: code ?? 'error', message: error.message };
  }
  return { code: 'error', message: String(error) };
}

/** 路由分发。返回 true 表示已处理。 */
export async function handleTradingRoute(
  req: TradingRequest,
  res: TradingResponse,
  route: string,
  runtime: TradingRuntime,
  options: {
    readonly fetch?: typeof fetch;
    readonly backtestEngines?: import('../backtest/engines.ts').BacktestEngineRegistry;
    /** 交易所 Key 服务;没有时 `/exchanges*` 回 503,而不是假装成功。 */
    readonly exchanges?: ExchangeService;
    /** 数据源投影；`/executors` 用它补 label/source/assetClass。 */
    readonly sources?: readonly PluginSourceInfo[];
    /** 行情湖；`/executors` 用它补 kinds/timeframes/symbols/coverage。 */
    readonly lake?: LakeRouteDeps;
    /**
     * 行情面 ticker → 交易面 instrumentId（`GET /trading/instrument`）。
     * 缺席时这条路由回 404，界面回退，而不是假装解析成功。
     */
    readonly instrumentIdOf?: (venue: string, ticker: string) => string | undefined;
    /** 新 JSONL 会话的权益曲线；旧 runtime 里没有这条会话时用它。 */
    readonly executorEquityFallback?: (executorSessionId: string, options: { readonly limit?: number }) => Promise<unknown>;
  } = {},
): Promise<boolean> {
  if (route !== '/trading' && !route.startsWith('/trading/')) return false;
  /*
   * 客户端每次请求都带语言;Host 侧没有 `ctx.locale`,审批问题面板要按人眼前
   * 这一页的语言出文案。没有这个头时保留上一次;从没收到过就用默认语言。
   */
  const localeHeader = req.headers?.[LOCALE_HEADER];
  setApprovalLocale(Array.isArray(localeHeader) ? localeHeader[0] : localeHeader);
  const method = (req.method ?? 'GET').toUpperCase();
  const path = (route.split('?')[0] ?? route).slice('/trading'.length) || '/';

  try {
    /*
     * 图表下单要的是**交易面** instrumentId，而图表只给出行情面 ticker
     * （`BINANCE:BTCUSD_PERP`）。这个映射是交易所知识，只能在 provider 里；
     * 这条路由把它转出去，端点数据（图表 → 下单 → 风控白名单 → 持仓匹配）
     * 因此不会再各写一份字符串拼接。
     */
    if (path === '/instrument') {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      if (options.instrumentIdOf === undefined) {
        send(res, 404, { code: 'unknown-instrument', message: '这个部署没有提供标的身份映射。' });
        return true;
      }
      const raw = new URL(req.url ?? '/', 'http://localhost').searchParams.get('instrument') ?? '';
      const colon = raw.indexOf(':');
      const venue = colon < 0 ? '' : raw.slice(0, colon).trim().toLowerCase();
      const ticker = colon < 0 ? '' : raw.slice(colon + 1).trim();
      const instrumentId = venue === '' || ticker === '' ? undefined : options.instrumentIdOf(venue, ticker);
      if (instrumentId === undefined) {
        send(res, 404, { code: 'unknown-instrument', message: `${raw.trim() || '(空)'} 没有交易面的标的身份。` });
        return true;
      }
      send(res, 200, { ok: true, instrumentId });
      return true;
    }

    if (path === '/backtest-engines') {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      if (options.backtestEngines === undefined) {
        send(res, 503, { code: 'not-implemented', message: '这个部署没有接回测引擎。' });
        return true;
      }
      send(res, 200, { engines: options.backtestEngines.list() });
      return true;
    }

    if (path === '/backtest/run') {
      if (method !== 'POST') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      if (options.backtestEngines === undefined) {
        send(res, 503, { code: 'not-implemented', message: '这个部署没有接回测引擎。' });
        return true;
      }
      const body = await readJson(req);
      if (!body.ok) {
        send(res, 400, { code: 'bad-args', message: body.message });
        return true;
      }
      const raw = typeof body.value === 'object' && body.value !== null && !Array.isArray(body.value)
        ? body.value as Record<string, unknown>
        : {};
      const sources = Array.isArray(raw['sources']) ? raw['sources'].filter((source): source is string => typeof source === 'string') : [];
      const bars = Array.isArray(raw['bars']) ? raw['bars'] : [];
      const initialCash = typeof raw['initialCash'] === 'number' ? raw['initialCash'] : 0;
      if (sources.length === 0 || bars.length < 2 || initialCash <= 0) {
        send(res, 400, { code: 'bad-args', message: 'sources、bars(至少两根)和 initialCash 都必填。' });
        return true;
      }
      const engine = options.backtestEngines.find(sources);
      if (engine === undefined) {
        send(res, 404, { code: 'engine-not-found', message: '没有引擎覆盖这组数据源。' });
        return true;
      }
      const result = await engine.run({ sources, bars: bars as never, initialCash });
      send(res, 200, { result });
      return true;
    }

    if (path === '/backtest/sessions') {
      if (method !== 'POST') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      if (options.backtestEngines === undefined) {
        send(res, 503, { code: 'not-implemented', message: '这个部署没有接回测引擎。' });
        return true;
      }
      const body = await readJson(req);
      if (!body.ok) {
        send(res, 400, { code: 'bad-args', message: body.message });
        return true;
      }
      const raw = typeof body.value === 'object' && body.value !== null && !Array.isArray(body.value)
        ? body.value as Record<string, unknown>
        : {};
      const textOf = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
      const strategyId = textOf(raw['strategyId']);
      const name = textOf(raw['name']);
      const instrumentId = textOf(raw['instrumentId']);
      const sources = Array.isArray(raw['sources'])
        ? raw['sources'].filter((source): source is string => typeof source === 'string' && source.trim() !== '')
        : [];
      const bars = Array.isArray(raw['bars']) ? raw['bars'] : [];
      const initialCash = typeof raw['initialCash'] === 'number' && Number.isFinite(raw['initialCash']) ? raw['initialCash'] : 0;
      if (strategyId === '' || name === '' || sources.length === 0 || bars.length < 2 || initialCash <= 0) {
        send(res, 400, { code: 'bad-args', message: 'strategyId、name、sources、bars(至少两根)和 initialCash 都必填。' });
        return true;
      }
      const engine = options.backtestEngines.find(sources);
      if (engine === undefined) {
        send(res, 404, { code: 'engine-not-found', message: '没有引擎覆盖这组数据源。' });
        return true;
      }
      // 引擎先跑完再建 Executor Session:计算失败时不会留下一条没有绩效的空 Executor Session。
      const result = await engine.run({ sources, bars: bars as never, initialCash });
      const slug = textOf(raw['slug']);
      const created = await runtime.createBacktestExecutorSession({
        strategyId,
        name,
        ...(slug === '' ? {} : { slug }),
        ...(instrumentId === '' ? {} : { instrumentId }),
        initialCash,
        sourceId: sources[0]!.toLowerCase(),
        bars: bars as never,
        result,
      });
      send(res, 200, created);
      return true;
    }

    if (path === '/backtest/estimate') {
      if (method !== 'POST') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      if (options.backtestEngines === undefined) {
        send(res, 503, { code: 'not-implemented', message: '这个部署没有接回测引擎。' });
        return true;
      }
      const body = await readJson(req);
      if (!body.ok) {
        send(res, 400, { code: 'bad-args', message: body.message });
        return true;
      }
      const raw = typeof body.value === 'object' && body.value !== null && !Array.isArray(body.value)
        ? body.value as Record<string, unknown>
        : {};
      const sources = Array.isArray(raw['sources']) ? raw['sources'].filter((source): source is string => typeof source === 'string') : [];
      if (sources.length === 0) {
        send(res, 400, { code: 'bad-args', message: 'sources 必填。' });
        return true;
      }
      const engine = options.backtestEngines.find(sources);
      if (engine === undefined) {
        send(res, 404, { code: 'engine-not-found', message: '没有引擎覆盖这组数据源。' });
        return true;
      }
      // 估算与 /backtest/run 走同一个「谁覆盖这组数据源」的答案:两处若各自挑引擎,
      // 界面上看到的费用就可能不是这次回测实际会用的那一套。
      const estimate = await engine.estimate({ sources });
      send(res, 200, { estimate });
      return true;
    }

    if (path === '/exchanges' || path.startsWith('/exchanges/')) {
      if (options.exchanges === undefined) {
        send(res, 503, { code: 'not-implemented', message: '这个部署没有接交易所 Key 服务。' });
        return true;
      }
      if (path === '/exchanges') {
        if (method === 'GET' || method === 'HEAD') {
          const { connections, exchanges } = await options.exchanges.list();
          send(res, 200, { connections, exchanges });
          return true;
        }
        if (method !== 'POST') {
          send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
          return true;
        }
        const body = await readJson(req);
        if (!body.ok) {
          send(res, 400, { code: 'bad-args', message: body.message });
          return true;
        }
        const raw = typeof body.value === 'object' && body.value !== null && !Array.isArray(body.value)
          ? body.value as Record<string, unknown>
          : {};
        if (typeof raw['exchange'] !== 'string' || raw['exchange'].trim() === ''
          || (raw['mode'] !== 'live' && raw['mode'] !== 'testnet')) {
          send(res, 400, { code: 'bad-args', message: 'exchange/mode are required' });
          return true;
        }
        const credentials = typeof raw['credentials'] === 'object' && raw['credentials'] !== null && !Array.isArray(raw['credentials'])
          ? Object.fromEntries(Object.entries(raw['credentials'] as Record<string, unknown>)
            .filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
          : {
            // 旧客户端只发 apiKey/apiSecret;把它折成通用的凭据对象。
            ...(typeof raw['apiKey'] === 'string' ? { apiKey: raw['apiKey'] } : {}),
            ...(typeof raw['apiSecret'] === 'string' ? { apiSecret: raw['apiSecret'] } : {}),
          };
        const proxy = typeof raw['proxy'] === 'object' && raw['proxy'] !== null && !Array.isArray(raw['proxy'])
          ? raw['proxy'] as Record<string, unknown>
          : undefined;
        const proxyMode = proxy?.['mode'];
        const connection = await options.exchanges.create({
          exchange: raw['exchange'].trim(),
          mode: raw['mode'],
          ...(typeof raw['label'] === 'string' ? { label: raw['label'] } : {}),
          credentials,
          ...(proxy === undefined ? {} : {
            proxy: {
              mode: proxyMode === 'none' || proxyMode === 'custom' ? proxyMode : 'global',
              url: typeof proxy['url'] === 'string' ? proxy['url'] : '',
            },
          }),
        });
        const { settings, exchanges } = await options.exchanges.list();
        send(res, 200, { connection, settings, exchanges });
        return true;
      }
      const match = /^\/exchanges\/([^/]+)(\/refresh)?$/.exec(path);
      if (match === null) {
        send(res, 404, { code: 'not-found', message: `没有这条交易所路由:${path}` });
        return true;
      }
      const connectionId = decodeURIComponent(match[1]!);
      if (match[2] === '/refresh') {
        if (method !== 'POST') {
          send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
          return true;
        }
        const connection = await options.exchanges.refresh(connectionId);
        const { settings, exchanges } = await options.exchanges.list();
        send(res, 200, { connection, settings, exchanges });
        return true;
      }
      if (method !== 'DELETE') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const removed = await options.exchanges.remove(connectionId);
      const { settings, exchanges } = await options.exchanges.list();
      send(res, 200, { ...removed, settings, exchanges });
      return true;
    }

    if (path === '/egress-ip') {
      if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      /*
       * 白名单要填的是**这把 Key 真正会用的**出口 IP，而它不仅取决于全局代理：
       * 交易所连接还能选「不使用代理」或专用代理。GET 保持旧语义（全局代理），
       * POST 带上这次选择。探测目标仍然写死（见 egress.ts），入参只影响从哪出去。
       */
      const direct: EgressFetch = options.fetch === undefined
        ? (url, init) => fetch(url, init) as unknown as Promise<EgressResponse>
        : options.fetch as unknown as EgressFetch;
      let proxy: ProxySettings | undefined;
      if (method === 'POST') {
        const body = await readJson(req);
        if (!body.ok) {
          send(res, 400, { code: 'bad-args', message: body.message });
          return true;
        }
        const raw = typeof body.value === 'object' && body.value !== null && !Array.isArray(body.value)
          ? body.value as Record<string, unknown>
          : {};
        const spec = typeof raw['proxy'] === 'object' && raw['proxy'] !== null && !Array.isArray(raw['proxy'])
          ? raw['proxy'] as Record<string, unknown>
          : {};
        const mode = spec['mode'];
        if (mode === 'none') {
          proxy = { enabled: false, url: '' };
        } else if (mode === 'custom') {
          const url = typeof spec['url'] === 'string' ? spec['url'].trim() : '';
          // 地址不可用时不能静默回退直连：那会把一个「直连 IP」当成专用代理的出口报上去。
          if (parseProxyUrl(url) === undefined) {
            send(res, 400, { code: 'bad-args', message: '专用代理地址不可用(只支持 http://)。' });
            return true;
          }
          proxy = { enabled: true, url };
        } else if (mode !== 'global') {
          send(res, 400, { code: 'bad-args', message: 'proxy.mode 必须是 global / none / custom。' });
          return true;
        }
      }
      const found = proxy === undefined
        ? (options.fetch === undefined ? await runtime.egressIp() : await probeEgressIp(direct))
        : await probeEgressIp(createEgressFetch(proxy, { fetchImpl: direct }));
      if (found === undefined) {
        send(res, 502, { code: 'egress-ip-unavailable', message: '无法探测当前出口 IP。' });
        return true;
      }
      send(res, 200, {
        ip: found.ip,
        ...(found.ipv4 === undefined ? {} : { ipv4: found.ipv4 }),
        ...(found.ipv6 === undefined ? {} : { ipv6: found.ipv6 }),
        source: found.source,
        at: Date.now(),
      });
      return true;
    }

    if (path === '/executors') {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      /*
       * 分页 + 过滤 + 一次湖索引。
       *
       * `allSeries()` 是 SQLite 全表（本机 7k 行），以前它在**每个执行器**的 map 里
       * 各调一次、再逐条 parseSeriesId —— 本机 222 个执行器就是 222 次全表扫描，
       * 同步 CPU 会把同轮发出的 /trading/state 堵在后面。这里先按查询过滤出**本页**
       * 的执行器，只对本页建一次索引；不分页时仍返回全量（兼容旧客户端）。
       */
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams;
      const modeFilter = (query.get('mode') ?? '').trim();
      const venueFilter = (query.get('venue') ?? '').trim();
      const marketTypeFilter = (query.get('marketType') ?? '').trim();
      const textFilter = (query.get('q') ?? '').trim().toLowerCase();
      /** 执行器的市场身份；与下面 map 里用的是同一套判据。 */
      const keysOf = (executor: import('./executors.ts').TradingExecutor): {
        readonly venue: string | undefined;
        readonly marketType: string | undefined;
        readonly mode: string | undefined;
      } => {
        const parsed = parseExecutorId(executor.id);
        return {
          // 裸 id 不是执行器 id：宁可没有 venue，也不要拿整串顶替。
          venue: executor.venue ?? (parsed.mode === undefined ? undefined : parsed.venue),
          marketType: executor.marketType,
          mode: executor.mode ?? parsed.mode,
        };
      };
      const selectable = runtime.executors.list().filter((executor) => executor.selectable !== false);
      const filtered = selectable.filter((executor) => {
        const keys = keysOf(executor);
        if (modeFilter !== '' && keys.mode !== modeFilter) return false;
        if (venueFilter !== '' && keys.venue !== venueFilter) return false;
        if (marketTypeFilter !== '' && keys.marketType !== marketTypeFilter) return false;
        if (textFilter !== '' && !`${executor.id} ${keys.venue ?? ''} ${keys.marketType ?? ''}`.toLowerCase().includes(textFilter)) return false;
        return true;
      });
      const rawLimit = Number(query.get('limit') ?? '0');
      const limit = Number.isSafeInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 0;
      const cursor = (query.get('cursor') ?? '').trim();
      let start = 0;
      if (cursor !== '') {
        const at = filtered.findIndex((executor) => executor.id === cursor);
        // 游标对应的执行器已经不在（插件热更新/移除）：从头开始，客户端按 id 去重。
        start = at < 0 ? 0 : at + 1;
      }
      const page = limit === 0 ? filtered : filtered.slice(start, start + limit);
      const hasNext = start + page.length < filtered.length;
      const nextCursor = hasNext && page.length > 0 ? page[page.length - 1]!.id : undefined;
      interface SeriesBucket {
        readonly kinds: Set<string>;
        readonly timeframes: Set<string>;
        readonly symbols: Set<string>;
        readonly done: Set<string>;
      }
      const seriesByMarket = new Map<string, SeriesBucket>();
      // 与 installations.ts 同一条「已就绪」判据：最近 2 天内有数据。
      const recentFloor = Date.now() - 2 * 24 * 60 * 60 * 1_000;
      if (page.length > 0 && options.lake !== undefined) {
        for (const state of options.lake.cache.allSeries()) {
          try {
            const key = parseSeriesId(state.seriesId);
            const bucketKey = `${key.venue}\u0000${key.marketType}`;
            let bucket = seriesByMarket.get(bucketKey);
            if (bucket === undefined) {
              bucket = { kinds: new Set(), timeframes: new Set(), symbols: new Set(), done: new Set() };
              seriesByMarket.set(bucketKey, bucket);
            }
            bucket.kinds.add(key.kind);
            bucket.timeframes.add(key.tf);
            bucket.symbols.add(key.symbol);
            if (state.lastTs >= recentFloor) bucket.done.add(key.symbol);
          } catch {
            // 坏的 seriesId 与以前一样跳过，不影响其它执行器。
          }
        }
      }
      const executors = page.map((executor) => {
        const { venue, marketType, mode } = keysOf(executor);
        const source = venue === undefined ? undefined : options.sources?.find((item) => item.venue?.id === venue);
        const bucket = venue === undefined || marketType === undefined
          ? undefined
          : seriesByMarket.get(`${venue}\u0000${marketType}`);
        const dataKinds = bucket === undefined ? [] : [...bucket.kinds];
        const timeframes = bucket === undefined ? [] : [...bucket.timeframes];
        const symbols = bucket?.symbols.size ?? 0;
        const doneSymbols = bucket?.done.size ?? 0;
        return {
          id: executor.id,
          kind: executor.marketType === undefined
            ? kindOfExecutorId(executor.id)
            : kindOfExecutor({ marketType: executor.marketType, venue }),
          modes: executor.modes,
          orderTypes: executor.orderTypes ?? ['limit'],
          orderEntryTypes: executor.orderEntryTypes ?? (executor.modes.includes('paper') ? ORDER_ENTRY_TYPES : (executor.orderTypes ?? ['limit'])),
          timeInForces: executor.timeInForces ?? ['GTC'],
          postOnly: executor.postOnly === true,
          ...(executor.market === undefined ? {} : { market: executor.market }),
          ...(executor.timeframe === undefined ? {} : { timeframe: executor.timeframe }),
          ...(executor.settleCurrency === undefined ? {} : { settleCurrency: executor.settleCurrency }),
          ...(executor.accountKind === undefined ? {} : { accountKind: executor.accountKind }),
          ...(executor.supportsLeverage === undefined ? {} : { supportsLeverage: executor.supportsLeverage }),
          ...(executor.maxLeverage === undefined ? {} : { maxLeverage: executor.maxLeverage }),
          ...(executor.supportsShort === undefined ? {} : { supportsShort: executor.supportsShort }),
          ...(executor.fees === undefined ? {} : { fees: executor.fees }),
          ...(executor.lotSize === undefined ? {} : { lotSize: executor.lotSize }),
          ...(executor.settlementDays === undefined ? {} : { settlementDays: executor.settlementDays }),
          ...(executor.description === undefined ? {} : { description: executor.description }),
          ...(venue === undefined || venue === '' ? {} : { venue }),
          ...(marketType === undefined || marketType === '' ? {} : { marketType }),
          ...(mode === undefined ? {} : { mode }),
          ...(executor.credentialFields === undefined ? {} : { credentialFields: executor.credentialFields }),
          ...(source?.label === undefined ? {} : { label: source.label }),
          ...(source?.plugin === undefined ? {} : { source: source.plugin }),
          ...(source?.assetClass === undefined ? {} : { assetClass: source.assetClass }),
          ...(dataKinds.length === 0 ? {} : { dataKinds }),
          ...(timeframes.length === 0 ? {} : { timeframes }),
          ...(symbols === 0 ? {} : { symbols }),
          ...(symbols === 0 ? {} : { coveragePct: Math.round((doneSymbols / symbols) * 100) }),
        };
      });
      send(res, 200, {
        executors,
        hasNext,
        ...(nextCursor === undefined ? {} : { nextCursor }),
      });
      return true;
    }

    if (path === '/approvals') {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      send(res, 200, { approvals: runtime.approvals.list() });
      return true;
    }

    const cancelApprovalMatch = /^\/approvals\/([^/]+)$/.exec(path);
    if (cancelApprovalMatch !== null) {
      if (method !== 'DELETE') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const cancelId = decodeURIComponent(cancelApprovalMatch[1]!);
      const cancelEntry = runtime.approvals.list().find((item) => item.id === cancelId);
      if (cancelEntry !== undefined) {
        const approvalExecutorSession = runtime.status(cancelEntry.executorSessionId);
        if (approvalExecutorSession.sessionId !== '' && sessionOf(req) !== approvalExecutorSession.sessionId) {
          send(res, 403, { code: 'not-operator', message: 'only the operator session can cancel this approval' });
          return true;
        }
      }
      send(res, 200, { cancelled: runtime.approvals.cancel(cancelId) });
      return true;
    }

    const approvalMatch = /^\/approvals\/([^/]+)\/decide$/.exec(path);
    if (approvalMatch !== null) {
      if (method !== 'POST') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const body = await readJson(req);
      const raw = body.ok && typeof body.value === 'object' && body.value !== null ? body.value as Record<string, unknown> : {};
      if (raw.outcome !== 'allowed-once' && raw.outcome !== 'rejected') {
        send(res, 400, { code: 'bad-args', message: 'outcome must be allowed-once/rejected' });
        return true;
      }
      const decideId = decodeURIComponent(approvalMatch[1]!);
      const decideEntry = runtime.approvals.list().find((item) => item.id === decideId);
      if (decideEntry !== undefined) {
        const approvalExecutorSession = runtime.status(decideEntry.executorSessionId);
        if (approvalExecutorSession.sessionId !== '' && sessionOf(req) !== approvalExecutorSession.sessionId) {
          send(res, 403, { code: 'not-operator', message: 'only the operator session can decide this approval' });
          return true;
        }
      }
      const decided = runtime.approvals.decide(decideId, raw.outcome);
      if (decided === undefined) {
        send(res, 404, { code: 'approval-not-found', message: 'approval not found' });
        return true;
      }
      send(res, 200, { approval: decided });
      return true;
    }

    if (path === '/audit') {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const limit = Math.min(Math.max(Number(new URL(req.url ?? '/', 'http://localhost').searchParams.get('limit') ?? 100), 1), 500);
      send(res, 200, { entries: await runtime.readAudit(limit) });
      return true;
    }

    if (path === '/' || path === '/state') {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const [accounts, strategies] = await Promise.all([runtime.accounts.read(), runtime.strategies.read()]);
      /*
       * `venue` 由执行器注册表派生：`accounts.json` 只存 `executorId`，而执行器可能
       * 已经被卸载 —— 那就没有 venue，界面退到 `label`，不拿 id 的段去猜。
       */
      const withVenue = (account: TradingAccount): TradingAccount => {
        if (account.venue !== undefined) return account;
        const venue = runtime.executors.get(account.executorId)?.venue;
        return venue === undefined || venue === '' ? account : { ...account, venue };
      };
      // paper 账户是每条 Executor Session 的内部账，不属于用户可管理的账户列表；Executor Session 页面
      // 通过单独的 `paperAccounts` 按 accountId 找到它。
      const visibleAccounts = { ...accounts, items: accounts.items.filter((account) => account.mode !== 'paper').map(withVenue) };
      const synthesized = runtime.paperAccounts();
      const known = new Set(synthesized.map((account) => account.id));
      // 旧数据的 paper 账户可能还在 accounts.json；新数据只从 Executor Session 的 execution 合成。
      const paperAccounts = [...synthesized.map(withVenue), ...accounts.items.filter((account) => account.mode === 'paper' && !known.has(account.id)).map(withVenue)];
      send(res, 200, { accounts: visibleAccounts, ...(paperAccounts.length === 0 ? {} : { paperAccounts }), strategies, executorSessions: runtime.listExecutorSessions() });
      return true;
    }

    if (path === '/portfolios') {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。组合是只读视图。` });
        return true;
      }
      const { portfolios, failures } = await runtime.portfolioViews();
      send(res, 200, { portfolios, failures });
      return true;
    }

    if ((path === '/accounts' || path === '/strategies' || path === '/sessions' || path === '/orders') && method !== 'POST') {
      send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
      return true;
    }

    if (path === '/accounts' && method === 'POST') {
      const body = await readJson(req);
      if (!body.ok) {
        send(res, 400, { code: 'bad-args', message: body.message });
        return true;
      }
      const raw = typeof body.value === 'object' && body.value !== null ? body.value as Record<string, unknown> : {};
      const parsed = parseAccount(raw);
      if (!parsed.ok) {
        send(res, 400, { code: 'bad-args', message: parsed.message });
        return true;
      }
      if (parsed.value.mode === 'paper' || parsed.value.executorId.startsWith('paper:')) {
        send(res, 400, { code: 'paper-account-removed', message: 'paper 账户属于每一个执行会话，不再单独创建。' });
        return true;
      }
      const result = await runtime.createAccount(parsed.value, typeof raw.baseRevision === 'number' ? raw.baseRevision : 0, credentialsOf(raw));
      send(res, 200, result);
      return true;
    }

    if (path === '/strategies' && method === 'POST') {
      const body = await readJson(req);
      if (!body.ok) {
        send(res, 400, { code: 'bad-args', message: body.message });
        return true;
      }
      const raw = typeof body.value === 'object' && body.value !== null ? body.value as Record<string, unknown> : {};
      const parsed = parseStrategy(raw);
      if (!parsed.ok) {
        send(res, 400, { code: 'bad-args', message: parsed.message });
        return true;
      }
      const result = await runtime.createStrategy(parsed.value, typeof raw.baseRevision === 'number' ? raw.baseRevision : 0);
      send(res, 200, result);
      return true;
    }

    if (path === '/allocations') {
      if (method === 'GET' || method === 'HEAD') {
        const snapshot = await runtime.allocations.read();
        send(res, 200, { allocations: snapshot.items, revision: snapshot.revision });
        return true;
      }
      if (method === 'PUT') {
        const body = await readJson(req);
        if (!body.ok) {
          send(res, 400, { code: 'bad-args', message: body.message });
          return true;
        }
        const raw = typeof body.value === 'object' && body.value !== null ? body.value as Record<string, unknown> : {};
        if (!Array.isArray(raw.allocations) || typeof raw.baseRevision !== 'number') {
          send(res, 400, { code: 'bad-args', message: 'allocations/baseRevision are required' });
          return true;
        }
        const items: Allocation[] = [];
        for (const entry of raw.allocations) {
          const parsed = parseAllocation(entry);
          if (!parsed.ok) {
            send(res, 400, { code: 'bad-args', message: parsed.message });
            return true;
          }
          items.push(parsed.value);
        }
        const result = await runtime.replaceAllocations(items, raw.baseRevision);
        send(res, 200, { allocations: result.items, revision: result.revision });
        return true;
      }
      send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
      return true;
    }

    if (path === '/sessions' && method === 'POST') {
      const body = await readJson(req);
      if (!body.ok) {
        send(res, 400, { code: 'bad-args', message: body.message });
        return true;
      }
      const raw = (typeof body.value === 'object' && body.value !== null ? body.value : {}) as Record<string, unknown>;
      if (typeof raw.strategyId !== 'string' || typeof raw.name !== 'string') {
        send(res, 400, { code: 'bad-args', message: 'strategyId/name are required' });
        return true;
      }
      const execution = parseExecutionInput(raw.execution);
      if (!execution.ok) {
        send(res, 400, { code: 'bad-args', message: execution.message });
        return true;
      }
      const executorSession = await runtime.createExecutorSession({
        strategyId: raw.strategyId,
        name: raw.name,
        execution: execution.value,
        ...(typeof raw.slug === 'string' ? { slug: raw.slug } : {}),
        ...(typeof raw.riskRuleId === 'string' && raw.riskRuleId !== '' ? { riskRuleId: raw.riskRuleId } : {}),
        ...(typeof raw.riskRuleConfig === 'object' && raw.riskRuleConfig !== null ? { riskRuleConfig: raw.riskRuleConfig as never } : {}),
        ...(typeof raw.sourceId === 'string' ? { sourceId: raw.sourceId } : {}),
        ...(typeof raw.sessionId === 'string' ? { sessionId: raw.sessionId } : {}),
      });
      send(res, 200, { executorSession });
      return true;
    }

    const accountTestMatch = /^\/accounts\/([^/]+)\/test$/.exec(path);
    if (accountTestMatch !== null) {
      if (method !== 'POST') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const result = await runtime.testAccount(decodeURIComponent(accountTestMatch[1]!));
      send(res, result.ok ? 200 : statusOf(result.code), result);
      return true;
    }

    const accountSummaryMatch = /^\/accounts\/([^/]+)\/summary$/.exec(path);
    if (accountSummaryMatch !== null) {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      // executorSessionId 是可选的 PnL 基线:同一账户在不同 Executor Session 里的初始资金可以不同。
      const executorSessionId = new URL(req.url ?? '/', 'http://localhost').searchParams.get('executorSessionId') ?? undefined;
      send(res, 200, { summary: await runtime.accountSummary(decodeURIComponent(accountSummaryMatch[1]!), executorSessionId) });
      return true;
    }

    const accountPositionsMatch = /^\/accounts\/([^/]+)\/positions$/.exec(path);
    if (accountPositionsMatch !== null) {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      send(res, 200, { positions: await runtime.accountPositions(decodeURIComponent(accountPositionsMatch[1]!)) });
      return true;
    }

    const accountMatch = /^\/accounts\/([^/]+)$/.exec(path);
    if (accountMatch !== null) {
      if (method === 'DELETE') {
        send(res, 200, await runtime.removeAccount(decodeURIComponent(accountMatch[1]!)));
        return true;
      }
      if (method !== 'PATCH' && method !== 'PUT') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const body = await readJson(req);
      if (!body.ok) {
        send(res, 400, { code: 'bad-args', message: body.message });
        return true;
      }
      const raw = (typeof body.value === 'object' && body.value !== null ? body.value : {}) as Record<string, unknown>;
      if (typeof raw.baseRevision !== 'number' || typeof raw.label !== 'string') {
        send(res, 400, { code: 'bad-args', message: 'label/baseRevision are required' });
        return true;
      }
      const patch: {
        label: string;
        mode?: TradingAccount['mode'];
        executorId?: string;
        credentialRef?: TradingAccount['credentialRef'];
        defaultRiskRuleId?: string;
        leverage?: number;
        marginMode?: TradingAccount['marginMode'];
        positionMode?: TradingAccount['positionMode'];
      } = { label: raw.label };
      if (raw.leverage !== undefined) {
        const leverage = Number(raw.leverage);
        if (!Number.isFinite(leverage) || leverage < 1 || leverage > 125) {
          send(res, 400, { code: 'bad-args', message: 'leverage 必须是 1–125 之间的数字。' });
          return true;
        }
        patch.leverage = leverage;
      }
      if (raw.marginMode !== undefined) {
        if (raw.marginMode !== 'cross' && raw.marginMode !== 'isolated') {
          send(res, 400, { code: 'bad-args', message: 'marginMode 只能是 cross 或 isolated。' });
          return true;
        }
        patch.marginMode = raw.marginMode;
      }
      if (raw.positionMode !== undefined) {
        if (raw.positionMode !== 'one-way' && raw.positionMode !== 'hedge') {
          send(res, 400, { code: 'bad-args', message: 'positionMode 只能是 one-way 或 hedge。' });
          return true;
        }
        patch.positionMode = raw.positionMode;
      }
      if (raw.mode === 'paper') {
        send(res, 400, { code: 'paper-account-removed', message: 'paper 账户属于每一个执行会话，不能改成 paper。' });
        return true;
      }
      if (raw.mode === 'testnet' || raw.mode === 'live') patch.mode = raw.mode;
      if (typeof raw.executorId === 'string' && raw.executorId.trim() !== '') {
        if (raw.executorId.startsWith('paper:')) {
          send(res, 400, { code: 'paper-account-removed', message: 'paper 执行器只服务执行会话自己的纸面账户。' });
          return true;
        }
        patch.executorId = raw.executorId;
      }
      if (typeof raw.credentialRef === 'object' && raw.credentialRef !== null && !Array.isArray(raw.credentialRef)) {
        patch.credentialRef = raw.credentialRef as TradingAccount['credentialRef'];
      }
      const ruleId = typeof raw.riskRuleId === 'string' ? raw.riskRuleId : raw.defaultRiskRuleId;
      if (typeof ruleId === 'string' && ruleId !== '') patch.defaultRiskRuleId = ruleId;
      send(res, 200, await runtime.updateAccount(decodeURIComponent(accountMatch[1]!), patch, credentialsOf(raw)));
      return true;
    }

    const strategyDocumentMatch = /^\/strategies\/([^/]+)\/document$/.exec(path);
    if (strategyDocumentMatch !== null) {
      const strategyId = strategyDocumentMatch[1] as string;
      if (method === 'GET' || method === 'HEAD') {
        const document = await runtime.readStrategyDocument(strategyId);
        send(res, 200, document);
        return true;
      }
      if (method === 'PUT') {
        const body = await readJson(req);
        if (!body.ok) {
          send(res, 400, { code: 'bad-args', message: body.message });
          return true;
        }
        if (typeof body.value !== 'object' || body.value === null || Array.isArray(body.value)
          || typeof (body.value as Record<string, unknown>)['markdown'] !== 'string') {
          send(res, 400, { code: 'bad-args', message: 'markdown 必须是非空字符串。' });
          return true;
        }
        const markdown = (body.value as Record<string, string>)['markdown'] as string;
        const document = await runtime.writeStrategyDocument(strategyId, markdown);
        send(res, 200, document);
        return true;
      }
      send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
      return true;
    }

    /*
     * 策略的信号脚本。没有脚本时回 200 + `configured:false`:详情页要画的是
     * 「还没有 signal.pine」这个正常状态,不是一次读取失败。
     */
    const strategySignalMatch = /^\/strategies\/([^/]+)\/signal$/.exec(path);
    if (strategySignalMatch !== null) {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const strategyId = decodeURIComponent(strategySignalMatch[1] as string);
      const script = await runtime.readSignalScript(strategyId);
      send(res, 200, script === undefined
        ? { configured: false }
        : { configured: true, path: script.path, script: script.script, config: script.config });
      return true;
    }

    // 策略目录的真实清单:详情页文件表的唯一来源,不靠客户端猜两个文件名。
    const strategyFilesMatch = /^\/strategies\/([^/]+)\/files$/.exec(path);
    if (strategyFilesMatch !== null) {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      send(res, 200, await runtime.listStrategyFiles(decodeURIComponent(strategyFilesMatch[1] as string)));
      return true;
    }

    // 策略切片的 NAV/PnL 序列:由成交 + mark 观测派生,不存在组合表里。
    const strategyNavMatch = /^\/strategies\/([^/]+)\/nav$/.exec(path);
    if (strategyNavMatch !== null) {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams;
      const numeric = (name: string): number | undefined => {
        const raw = query.get(name);
        if (raw === null || raw.trim() === '') return undefined;
        const value = Number(raw);
        return Number.isFinite(value) ? value : undefined;
      };
      const from = numeric('from');
      const to = numeric('to');
      const maxPoints = numeric('maxPoints');
      send(res, 200, await runtime.strategyNav(decodeURIComponent(strategyNavMatch[1] as string), {
        ...(from === undefined ? {} : { from }),
        ...(to === undefined ? {} : { to }),
        ...(maxPoints === undefined ? {} : { maxPoints }),
      }));
      return true;
    }

    const strategyMatch = /^\/strategies\/([^/]+)\/(attach|detach)$/.exec(path);
    if (strategyMatch !== null) {
      if (method !== 'POST') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const strategyId = decodeURIComponent(strategyMatch[1]!);
      if (strategyMatch[2] === 'attach') {
        const body = await readJson(req);
        const raw = body.ok && typeof body.value === 'object' && body.value !== null ? body.value as Record<string, unknown> : {};
        if (typeof raw.sessionId !== 'string' || raw.sessionId === '') {
          send(res, 400, { code: 'bad-args', message: 'sessionId is required' });
          return true;
        }
        send(res, 200, await runtime.attachStrategy(strategyId, raw.sessionId));
        return true;
      }
      send(res, 200, await runtime.detachStrategy(strategyId));
      return true;
    }

    /*
     * 删除 Strategy:向导在 strategy.md 写入失败时用它回滚。baseRevision 可以放在
     * query 里(DELETE 客户端的默认写法)或 JSON body 里;两者都没有就 400,绝不
     * 用 0 去碰运气 —— 那会在已有 Strategy 的工作区里必然 stale-revision。
     */
    const strategyIdMatch = /^\/strategies\/([^/]+)$/.exec(path);
    if (strategyIdMatch !== null) {
      if (method !== 'DELETE') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams.get('baseRevision');
      const queryRevision = query === null ? undefined : Number(query);
      const body = queryRevision === undefined ? await readJson(req) : undefined;
      const raw = body?.ok === true && typeof body.value === 'object' && body.value !== null
        ? body.value as Record<string, unknown>
        : {};
      const bodyRevision = typeof raw['baseRevision'] === 'number' ? raw['baseRevision'] : undefined;
      const candidate = queryRevision ?? bodyRevision;
      if (candidate === undefined || !Number.isSafeInteger(candidate) || candidate < 0) {
        send(res, 400, { code: 'bad-args', message: 'baseRevision is required' });
        return true;
      }
      const result = await runtime.removeStrategy(decodeURIComponent(strategyIdMatch[1]!), candidate);
      send(res, 200, result);
      return true;
    }

    const cancelOrderMatch = /^\/sessions\/([^/]+)\/orders\/([^/]+)$/.exec(path);
    if (cancelOrderMatch !== null) {
      if (method !== 'DELETE') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const cancelExecutorSession = runtime.status(decodeURIComponent(cancelOrderMatch[1]!));
      if (cancelExecutorSession.sessionId !== '' && sessionOf(req) !== cancelExecutorSession.sessionId) {
        send(res, 403, { code: 'not-operator', message: 'only the operator session can cancel this order' });
        return true;
      }
      send(res, 200, { cancelled: await runtime.cancelOrder(cancelExecutorSession.id, decodeURIComponent(cancelOrderMatch[2]!)) });
      return true;
    }

    const unknownMatch = /^\/sessions\/([^/]+)\/unknown-orders\/([^/]+)\/resolve$/.exec(path);
    if (unknownMatch !== null) {
      if (method !== 'POST') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const executorSessionId = decodeURIComponent(unknownMatch[1]!);
      const clientOrderId = decodeURIComponent(unknownMatch[2]!);
      const executorSession = runtime.status(executorSessionId);
      if (executorSession.sessionId !== '' && sessionOf(req) !== executorSession.sessionId) {
        send(res, 403, { code: 'not-operator', message: 'only the operator session can resolve an unknown order' });
        return true;
      }
      const next = await runtime.resolveUnknownOrder(executorSessionId, clientOrderId);
      send(res, 200, { executorSession: next });
      return true;
    }

    /*
     * Executor Session 的账户权益曲线。GET 会按需追加一个采样点(`?sample=0` 可关闭):曲线是
     * 「读到账户快照的时刻」的事实,客户端不该拿成交自己重算 —— 入金/出金/资金
     * 费率都会让两者对不上。
     */
    const sessionEquityMatch = /^\/sessions\/([^/]+)\/equity$/.exec(path);
    if (sessionEquityMatch !== null) {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
      const executorSessionId = decodeURIComponent(sessionEquityMatch[1] as string);
      const legacySession = runtime.listExecutorSessions().some((session) => session.id === executorSessionId);
      if (!legacySession && options.executorEquityFallback !== undefined) {
        const limitParam = params.get('limit');
        const limit = limitParam === null ? undefined : Number(limitParam);
        send(res, 200, await options.executorEquityFallback(executorSessionId, {
          ...(limit !== undefined && Number.isFinite(limit) ? { limit } : {}),
        }));
        return true;
      }
      const sample = params.get('sample') !== '0';
      /* `Number(null)` 是 0,不是 NaN:缺参数时必须先看 null,否则「最新页」会被当成 before=0。 */
      const beforeParam = params.get('before');
      const limitParam = params.get('limit');
      const before = beforeParam === null ? undefined : Number(beforeParam);
      const limit = limitParam === null ? undefined : Number(limitParam);
      send(res, 200, await runtime.executorSessionEquity(executorSessionId, {
        sample,
        ...(before !== undefined && Number.isFinite(before) ? { before } : {}),
        ...(limit !== undefined && Number.isFinite(limit) ? { limit } : {}),
      }));
      return true;
    }

    /*
     * 必须排在 `/sessions/:id` 之前：否则 `summaries` 会被当成一个 executorSessionId 去查。
     * 逗号分隔、允许空格；空段丢掉，全空按缺参数处理。
     */
    if (path === '/sessions/summaries') {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const rawIds = new URL(req.url ?? '/', 'http://localhost').searchParams.get('ids') ?? '';
      const ids = rawIds.split(',').map((id) => id.trim()).filter((id) => id !== '');
      if (ids.length === 0) {
        send(res, 400, { code: 'bad-args', message: 'ids 必填，用逗号分隔。' });
        return true;
      }
      send(res, 200, { summaries: await runtime.summarizeExecutorSessions(ids) });
      return true;
    }

    const sessionMatch = /^\/sessions\/([^/]+)(?:\/(start|stop|report|journal|kill-switch|open-orders|sync-orders|reconcile|files))?$/.exec(path);
    if (sessionMatch !== null) {
      const executorSessionId = decodeURIComponent(sessionMatch[1]!);
      const action = sessionMatch[2];
      if (action === undefined) {
        if (method !== 'GET' && method !== 'HEAD') {
          send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
          return true;
        }
        send(res, 200, { executorSession: runtime.status(executorSessionId) });
        return true;
      }
      const executorSession = runtime.status(executorSessionId);
      const mutating = action === 'start' || action === 'stop' || action === 'kill-switch' || action === 'reconcile' || action === 'sync-orders';
      if (mutating && method === 'POST' && executorSession.sessionId !== '' && sessionOf(req) !== executorSession.sessionId) {
        send(res, 403, { code: 'not-operator', message: 'only the operator session can change this executor session' });
        return true;
      }

      if (action !== 'report' && action !== 'journal' && action !== 'open-orders' && action !== 'files' && method !== 'POST') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      if (action === 'files') {
        if (method !== 'GET' && method !== 'HEAD') {
          send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
          return true;
        }
        send(res, 200, { files: await runtime.listExecutorSessionFiles(executorSessionId) });
        return true;
      }
      if (action === 'report') {
        if (method !== 'GET' && method !== 'HEAD') {
          send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
          return true;
        }
        send(res, 200, { report: await runtime.readSnapshot(executorSessionId, 'result.json') });
        return true;
      }
      if (action === 'open-orders') {
        if (method !== 'GET' && method !== 'HEAD') {
          send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
          return true;
        }
        send(res, 200, { orders: await runtime.openOrders(executorSessionId) });
        return true;
      }
      if (action === 'sync-orders') {
        send(res, 200, await runtime.syncExecutorSession(executorSessionId));
        return true;
      }
      if (action === 'journal') {
        if (method !== 'GET' && method !== 'HEAD') {
          send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
          return true;
        }
        const query = new URL(req.url ?? '/', 'http://localhost').searchParams;
        const kind = query.get('kind') ?? 'transactions';
        if (kind !== 'transactions' && kind !== 'events' && kind !== 'positions' && kind !== 'audit') {
          send(res, 400, { code: 'bad-args', message: 'kind must be transactions/events/positions/audit' });
          return true;
        }
        const limit = Math.min(Math.max(Number(query.get('limit') ?? 50), 1), 200);
        const fromSeq = Math.max(Number(query.get('from') ?? 0) || 0, 0);
        const journal = await runtime.readJournal(executorSessionId, kind, fromSeq, fromSeq === 0 ? undefined : limit);
        send(res, 200, { ...journal, records: fromSeq === 0 ? journal.records.slice(-limit) : journal.records });
        return true;
      }
      if (action === 'reconcile') {
        send(res, 200, { result: await runtime.reconcileExecutorSession(executorSessionId) });
        return true;
      }
      if (action === 'kill-switch') {
        const body = await readJson(req);
        const raw = body.ok && typeof body.value === 'object' && body.value !== null ? body.value as Record<string, unknown> : {};
        if (typeof raw.latched !== 'boolean') {
          send(res, 400, { code: 'bad-args', message: 'latched is required' });
          return true;
        }
        await runtime.setKillSwitch(executorSessionId, raw.latched);
        send(res, 200, { latched: raw.latched });
        return true;
      }
      if (action === 'start') {
        const body = await readJson(req);
        const raw = body.ok && typeof body.value === 'object' && body.value !== null ? body.value as Record<string, unknown> : {};
        const approval = raw.approval === 'allowed-once' || raw.approval === 'rejected' || raw.approval === 'unavailable' ? raw.approval : undefined;
        send(res, 200, { executorSession: await runtime.startExecutorSession(executorSessionId, approval, undefined, sessionOf(req)) });
        return true;
      }
      if (action === 'stop') {
        send(res, 200, { executorSession: await runtime.stopExecutorSession(executorSessionId) });
        return true;
      }
      const body = await readJson(req);
      const raw = body.ok && typeof body.value === 'object' && body.value !== null ? body.value as Record<string, unknown> : {};
      const approval = raw.approval === 'allowed-once' || raw.approval === 'rejected' || raw.approval === 'unavailable' ? raw.approval : undefined;
      const riskRuleId = typeof raw.riskRuleId === 'string' && raw.riskRuleId !== '' ? raw.riskRuleId : undefined;
      send(res, 200, { executorSession: await runtime.startExecutorSession(executorSessionId, approval, riskRuleId, sessionOf(req)) });
      return true;
    }

    if (path === '/reconcile-policies') {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      send(res, 200, {
        policies: RECONCILE_POLICIES.map((policy) => ({
          id: policy.id,
          label: policy.label,
          description: policy.description,
          builtin: true,
        })),
      });
      return true;
    }

    if (path === '/risk-rules') {
      if (method !== 'GET' && method !== 'HEAD') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      send(res, 200, {
        rules: runtime.riskRules.list().map((rule) => ({
          id: rule.id,
          ...(rule.version === undefined ? {} : { version: rule.version }),
          ...(rule.label === undefined ? {} : { label: rule.label }),
          ...(rule.description === undefined ? {} : { description: rule.description }),
          ...(rule.builtin === true ? { builtin: true } : {}),
        })),
      });
      return true;
    }

    if (path === '/trigger-states') {
      const executorSessionId = new URL(req.url ?? '/', 'http://localhost').searchParams.get('executorSessionId') ?? undefined;
      send(res, 200, { states: runtime.listTriggerStates(executorSessionId) });
      return true;
    }

    if (path === '/triggers') {
      if (method === 'GET' || method === 'HEAD') {
        const executorSessionId = new URL(req.url ?? '/', 'http://localhost').searchParams.get('executorSessionId') ?? undefined;
        send(res, 200, { triggers: runtime.listTriggers(executorSessionId) });
        return true;
      }
      if (method !== 'POST') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const body = await readJson(req);
      if (!body.ok) {
        send(res, 400, { code: 'bad-args', message: body.message });
        return true;
      }
      const raw = (typeof body.value === 'object' && body.value !== null ? body.value : {}) as Record<string, unknown>;
      if (typeof raw.executorSessionId !== 'string' || typeof raw.instrumentId !== 'string' || typeof raw.threshold !== 'number') {
        send(res, 400, { code: 'bad-args', message: 'executorSessionId/instrumentId/threshold are required' });
        return true;
      }
      if (raw.kind !== 'price.cross' && raw.kind !== 'pct.change') {
        send(res, 400, { code: 'bad-args', message: 'kind must be price.cross/pct.change' });
        return true;
      }
      const triggerExecutorSession = runtime.status(raw.executorSessionId);
      if (triggerExecutorSession.sessionId !== '' && sessionOf(req) !== triggerExecutorSession.sessionId) {
        send(res, 403, { code: 'not-operator', message: 'only the operator session can add triggers' });
        return true;
      }
      const spec = await runtime.addTrigger({
        id: typeof raw.id === 'string' ? raw.id : `trig_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
        executorSessionId: raw.executorSessionId, instrumentId: raw.instrumentId, kind: raw.kind, threshold: raw.threshold,
        ...(raw.direction === 'above' || raw.direction === 'below' ? { direction: raw.direction } : {}),
        ...(typeof raw.referencePrice === 'number' ? { referencePrice: raw.referencePrice } : {}),
        cooldownMs: typeof raw.cooldownMs === 'number' ? raw.cooldownMs : 60_000,
      });
      send(res, 200, { trigger: spec });
      return true;
    }

    const triggerMatch = /^\/triggers\/([^/]+)$/.exec(path);
    if (triggerMatch !== null) {
      if (method !== 'DELETE') {
        send(res, 405, { code: 'method-not-allowed', message: `不支持 ${method}。` });
        return true;
      }
      const triggerId = decodeURIComponent(triggerMatch[1]!);
      const trigger = runtime.listTriggers().find((item) => item.id === triggerId);
      if (trigger !== undefined) {
        const triggerExecutorSession = runtime.status(trigger.executorSessionId);
        if (triggerExecutorSession.sessionId !== '' && sessionOf(req) !== triggerExecutorSession.sessionId) {
          send(res, 403, { code: 'not-operator', message: 'only the operator session can remove triggers' });
          return true;
        }
      }
      send(res, 200, { removed: await runtime.removeTrigger(triggerId) });
      return true;
    }

    if (path === '/protective-orders' && method === 'POST') {
      const body = await readJson(req);
      if (!body.ok) {
        send(res, 400, { code: 'bad-args', message: body.message });
        return true;
      }
      const raw = (typeof body.value === 'object' && body.value !== null ? body.value : {}) as Record<string, unknown>;
      const executorSessionId = typeof raw.executorSessionId === 'string' ? raw.executorSessionId : '';
      const executorSession = executorSessionId === '' ? undefined : runtime.status(executorSessionId);
      if (executorSession === undefined) {
        send(res, 404, { code: 'session-not-found', message: 'executor session not found' });
        return true;
      }
      if (executorSession.sessionId !== '' && sessionOf(req) !== executorSession.sessionId) {
        send(res, 403, { code: 'not-operator', message: 'only the operator session can arm protection' });
        return true;
      }
      if ((raw.side !== 'sell' && raw.side !== 'buy') || typeof raw.instrumentId !== 'string'
        || typeof raw.qty !== 'number' || typeof raw.triggerPrice !== 'number'
        || (raw.direction !== 'above' && raw.direction !== 'below')) {
        send(res, 400, { code: 'bad-args', message: 'side/instrumentId/qty/triggerPrice/direction are required' });
        return true;
      }
      const order = await runtime.addProtectiveOrder({
        executorSessionId, instrumentId: raw.instrumentId,
        side: raw.side, qty: raw.qty,
        triggerPrice: raw.triggerPrice, direction: raw.direction,
        ...(typeof raw.ocoGroup === 'string' ? { ocoGroup: raw.ocoGroup } : {}),
        ...(typeof raw.clientOrderId === 'string' ? { clientOrderId: raw.clientOrderId } : {}),
      });
      send(res, 200, { order });
      return true;
    }

    if (path === '/protective-orders' && (method === 'GET' || method === 'HEAD')) {
      const url = new URL(`http://localhost${req.url ?? '/'}`);
      const executorSessionId = url.searchParams.get('executorSessionId') ?? undefined;
      send(res, 200, { orders: runtime.listProtectiveOrders(executorSessionId ?? undefined) });
      return true;
    }

    if (path.startsWith('/protective-orders/') && method === 'DELETE') {
      const id = decodeURIComponent(path.slice('/protective-orders/'.length));
      const order = runtime.listProtectiveOrders().find((item) => item.id === id);
      if (order === undefined) {
        send(res, 404, { code: 'protective-not-found', message: 'protective order not found' });
        return true;
      }
      const executorSession = runtime.status(order.executorSessionId);
      if (executorSession.sessionId !== '' && sessionOf(req) !== executorSession.sessionId) {
        send(res, 403, { code: 'not-operator', message: 'only the operator session can cancel protection' });
        return true;
      }
      send(res, 200, { cancelled: await runtime.cancelProtectiveOrder(id) });
      return true;
    }

    if (path === '/orders' && method === 'POST') {
      const body = await readJson(req);
      if (!body.ok) {
        send(res, 400, { code: 'bad-args', message: body.message });
        return true;
      }
      const raw = (typeof body.value === 'object' && body.value !== null ? body.value : {}) as Record<string, unknown>;
      const executorSessionId = typeof raw.executorSessionId === 'string' ? raw.executorSessionId : '';
      const executorSession = runtime.status(executorSessionId);
      if (executorSession.execution.kind === 'backtest') {
        send(res, 409, { code: 'session-backtest', message: '回测执行会话不接受下单。' });
        return true;
      }
      const parsed = parseOrderIntent({
        clientOrderId: typeof raw.clientOrderId === 'string' ? raw.clientOrderId : `coid_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
        executorSessionId,
        accountId: accountIdOfExecutorSession(executorSession) ?? '',
        instrumentId: raw.instrumentId,
        side: raw.side,
        type: raw.type,
        qty: raw.qty,
        limitPrice: raw.limitPrice,
        referencePrice: raw.referencePrice,
        stopPrice: raw.stopPrice,
        timeInForce: raw.timeInForce,
        postOnly: raw.postOnly,
        trailingStop: raw.trailingStop,
        basis: raw.basis,
        exitPlan: raw.exitPlan,
        ...(raw.reduceOnly === true ? { reduceOnly: true } : {}),
      });
      if (!parsed.ok) {
        send(res, 400, { code: 'bad-args', message: parsed.message });
        return true;
      }
      const caller = sessionOf(req);
      if (executorSession.sessionId !== '' && caller !== executorSession.sessionId) {
        send(res, 403, { code: 'not-operator', message: 'only the operator session can trade this executor session' });
        return true;
      }
      let approval: 'allowed-once' | 'rejected' | 'unavailable' | undefined;
      const orderRule = runtime.riskRules?.list().find((rule) => rule.id === executorSession.riskRuleId);
      if (orderRule?.requiresHuman !== false) {
        if (typeof raw.approvalId === 'string') {
          const pending = runtime.approvals.consume(raw.approvalId);
          if (pending === undefined) {
            send(res, 404, { code: 'approval-not-found', message: 'approval not found or expired' });
            return true;
          }
          if (pending.status === 'rejected') {
            send(res, 403, { code: 'approval-rejected', message: 'approval was rejected' });
            return true;
          }
          if (pending.status !== 'approved') {
            send(res, 409, { code: 'approval-pending', message: 'approval has not been decided' });
            return true;
          }
          if (!approvalMatches(pending.order, parsed.value, executorSessionId)) {
            send(res, 409, { code: 'approval-mismatch', message: 'approval does not match the order being replayed' });
            return true;
          }
          approval = 'allowed-once';
        } else if (raw.approval === 'allowed-once' || raw.approval === 'rejected' || raw.approval === 'unavailable') {
          approval = raw.approval;
        } else {
          const priceText = parsed.value.type === 'market'
            ? `market ~${parsed.value.referencePrice}`
            : `@ ${parsed.value.limitPrice}`;
          const pending = runtime.approvals.open({
            executorSessionId,
            summary: `${parsed.value.side} ${parsed.value.qty} ${parsed.value.instrumentId} ${priceText}`,
            order: {
              executorSessionId, instrumentId: parsed.value.instrumentId, side: parsed.value.side,
              qty: parsed.value.qty, clientOrderId: parsed.value.clientOrderId,
              ...(parsed.value.basis === '' ? {} : { basis: parsed.value.basis }),
              ...(parsed.value.reduceOnly === true ? { reduceOnly: true } : {}),
              ...(parsed.value.stopPrice === undefined ? {} : { stopPrice: parsed.value.stopPrice }),
              ...(parsed.value.stopKind === undefined ? {} : { stopKind: parsed.value.stopKind }),
              ...(parsed.value.timeInForce === undefined ? {} : { timeInForce: parsed.value.timeInForce }),
              ...(parsed.value.postOnly === true ? { postOnly: true } : {}),
              ...(parsed.value.trailingStop === undefined ? {} : { trailingStop: parsed.value.trailingStop }),
              ...(parsed.value.type === 'market'
                ? { type: 'market' as const, referencePrice: parsed.value.referencePrice }
                : { limitPrice: parsed.value.limitPrice }),
            },
          });
          send(res, 202, { approval: pending });
          return true;
        }
      }
      const result = await runtime.placeOrder({
        executorSessionId,
        intent: parsed.value,
        approval: approval ?? 'unavailable',
      });
      send(res, result.ok ? 200 : statusOf(result.code), result);
      return true;
    }

    send(res, 404, { code: 'not-found', message: `没有这条交易路由:${path}` });
    return true;
  } catch (error) {
    if (error instanceof ExchangeError) {
      // 探针失败要带着四项能力回给界面,否则用户只看到一句「失败」,无从知道
      // 是行情不通还是这把 Key 没有该市场权限。
      send(res, error.code === 'exchange-not-found' ? 404 : error.code === 'exchange-probe-failed' ? 422 : statusOf(error.code), {
        code: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      });
      return true;
    }
    const info = errorOf(error);
    send(res, statusOf(info.code), info);
    return true;
  }
}
