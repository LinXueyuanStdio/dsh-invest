/**
 * 核心 `/dsh-invest/trading/portfolios` 的客户端封装。
 *
 * 这里**只做 wire 层**:拼 URL、带会话头、把非 2xx 折成可读结果,并把未知 JSON
 * 收窄成本插件自己的形状。业务(轮询、选中、失败横幅)在 `components/asset-surface`。
 *
 * 资产页不重算组合:账户/策略两种切片由核心从成交与持仓快照派生(`GET
 * /dsh-invest/trading/portfolios`),这里只负责把它画出来。
 *
 * @module dsh-invest-asset/client/api
 */

/** 最小 fetch 面(测试注入)。 */
export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

/** 最小请求面。 */
export interface FetchInitLike {
  readonly method?: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
  readonly signal?: unknown;
}

/** fetch 的结构类型。 */
export type FetchLike = (input: string, init?: FetchInitLike) => Promise<FetchResponseLike>;

/** 组合切片维度。 */
export type AssetScope =
  | { readonly kind: 'account'; readonly accountId: string }
  | { readonly kind: 'strategy'; readonly strategyId: string };

/** 持仓行。 */
export interface AssetPosition {
  readonly instrumentId: string;
  /** 有符号:负数是空头。 */
  readonly qty: number;
  /** 成本价;空头由调用方用 `qty` 表达方向。 */
  readonly avgPrice: number;
  readonly markPrice: number;
  readonly notional: number;
  readonly unrealizedPnl: number;
  readonly weight: number;
}

/** 一行对账残差。 */
export interface AssetReconciliationRow {
  readonly instrumentId: string;
  readonly oursQty: number;
  readonly venueQty: number;
  readonly diffQty: number;
}

/** 执行模式。 */
export type AssetExecutorMode = 'paper' | 'testnet' | 'live';

/** 账户切片的执行器身份：provider 的持仓卡按 pluginId + kind 选型。 */
export interface AssetExecutorIdentity {
  readonly executorId: string;
  readonly pluginId: string;
  readonly kind: string;
  readonly venue: string;
  readonly mode: AssetExecutorMode;
  readonly marketType?: string;
  readonly currency?: string;
}

/** 一个组合切片(账户或策略)。 */
export interface AssetPortfolio {
  readonly id: string;
  readonly scope: AssetScope;
  readonly label: string;
  readonly asOf: number;
  readonly cash?: number;
  readonly equity?: number;
  readonly positions: readonly AssetPosition[];
  /** 只有账户切片有。 */
  readonly executor?: AssetExecutorIdentity;
  readonly exposure: { readonly net: number; readonly gross: number };
  readonly reconciliation?: readonly AssetReconciliationRow[];
  readonly realizedPnl: number;
  readonly unrealizedPnl: number;
}

/** 读不到的一个切片(核心的 `failures[]`)。 */
export interface AssetFailure {
  readonly id: string;
  readonly message: string;
}

/** 一次读取的结论。 */
export type AssetReadResult =
  | {
    readonly ok: true;
    readonly portfolios: readonly AssetPortfolio[];
    readonly failures: readonly AssetFailure[];
  }
  | {
    readonly ok: false;
    readonly code: string;
    readonly message: string;
    readonly retryable: boolean;
  };

/** API 依赖。 */
export interface AssetApiOptions {
  readonly fetcher?: FetchLike;
  /** 当前页面的会话 id(宿主解析工作区用;不是凭据)。 */
  readonly sessionId?: () => string | undefined;
  /** 当前工作区的绝对路径(会话服务给不出 cwd 时宿主用它)。 */
  readonly workspace?: () => string | undefined;
  /** 路由(测试可覆盖)。 */
  readonly basePath?: string;
  /** 单次请求时限。 */
  readonly timeoutMs?: number;
}

/** 客户端 API。 */
export interface AssetApi {
  read(): Promise<AssetReadResult>;
}

/** 把未知值收窄成普通对象(数组不算)。 */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** 有限数字。 */
function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 非空字符串。 */
function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** 一行持仓;字段不全就丢掉这一行(不拿 0 冒充缺失值)。 */
function positionOf(value: unknown): AssetPosition | undefined {
  const record = asRecord(value);
  if (record === null) return undefined;
  const instrumentId = text(record['instrumentId']);
  const qty = finite(record['qty']);
  const avgPrice = finite(record['avgPrice']);
  const markPrice = finite(record['markPrice']);
  if (instrumentId === undefined || qty === undefined || avgPrice === undefined || markPrice === undefined) {
    return undefined;
  }
  return {
    instrumentId,
    qty,
    avgPrice,
    markPrice,
    notional: finite(record['notional']) ?? qty * markPrice,
    unrealizedPnl: finite(record['unrealizedPnl']) ?? (markPrice - avgPrice) * qty,
    weight: finite(record['weight']) ?? 0,
  };
}

/** 一行对账残差。 */
function reconciliationOf(value: unknown): AssetReconciliationRow | undefined {
  const record = asRecord(value);
  if (record === null) return undefined;
  const instrumentId = text(record['instrumentId']);
  const oursQty = finite(record['oursQty']);
  const venueQty = finite(record['venueQty']);
  const diffQty = finite(record['diffQty']);
  if (instrumentId === undefined || oursQty === undefined || venueQty === undefined || diffQty === undefined) {
    return undefined;
  }
  return { instrumentId, oursQty, venueQty, diffQty };
}

/** 敞口:核心给了就用核心的,缺了才按定义从持仓行求和。 */
function exposureOf(
  value: unknown,
  positions: readonly AssetPosition[],
): { net: number; gross: number } {
  const record = asRecord(value);
  const net = finite(record?.['net']);
  const gross = finite(record?.['gross']);
  if (net !== undefined && gross !== undefined) return { net, gross };
  let derivedNet = 0;
  let derivedGross = 0;
  for (const position of positions) {
    derivedNet += position.notional;
    derivedGross += Math.abs(position.notional);
  }
  return { net: derivedNet, gross: derivedGross };
}

const EXECUTOR_MODES: readonly AssetExecutorMode[] = ['paper', 'testnet', 'live'];

/**
 * 收窄执行器身份;缺任一段就不认,不让卡片拿到半个身份。
 * @param value - 未知 JSON 值。
 * @returns 身份或 undefined。
 */
function executorIdentityOf(value: unknown): AssetExecutorIdentity | undefined {
  const record = asRecord(value);
  if (record === null) return undefined;
  const executorId = text(record['executorId']);
  const pluginId = text(record['pluginId']);
  const kind = text(record['kind']);
  const venue = text(record['venue']);
  const mode = text(record['mode']);
  if (executorId === undefined || pluginId === undefined || kind === undefined || venue === undefined) return undefined;
  if (mode === undefined || !(EXECUTOR_MODES as readonly string[]).includes(mode)) return undefined;
  const marketType = text(record['marketType']);
  const currency = text(record['currency']);
  return {
    executorId,
    pluginId,
    kind,
    venue,
    mode: mode as AssetExecutorMode,
    ...(marketType === undefined ? {} : { marketType }),
    ...(currency === undefined ? {} : { currency }),
  };
}

/**
 * 收窄一个组合切片。
 * @param value - 未知 JSON 值。
 * @returns 收窄后的切片;形状不足时 undefined。
 */
export function parsePortfolio(value: unknown): AssetPortfolio | undefined {
  const record = asRecord(value);
  if (record === null) return undefined;
  const id = text(record['id']);
  const label = text(record['label']);
  const scope = asRecord(record['scope']);
  if (id === undefined || label === undefined || scope === null) return undefined;
  let parsedScope: AssetScope;
  if (scope['kind'] === 'account' && text(scope['accountId']) !== undefined) {
    parsedScope = { kind: 'account', accountId: text(scope['accountId'])! };
  } else if (scope['kind'] === 'strategy' && text(scope['strategyId']) !== undefined) {
    parsedScope = { kind: 'strategy', strategyId: text(scope['strategyId'])! };
  } else {
    return undefined;
  }
  const rawPositions = Array.isArray(record['positions']) ? record['positions'] : [];
  const positions = rawPositions.flatMap((entry) => {
    const position = positionOf(entry);
    return position === undefined ? [] : [position];
  });
  const rawReconciliation = Array.isArray(record['reconciliation']) ? record['reconciliation'] : [];
  const reconciliation = rawReconciliation.flatMap((entry) => {
    const row = reconciliationOf(entry);
    return row === undefined ? [] : [row];
  });
  const cash = finite(record['cash']);
  const equity = finite(record['equity']);
  const executor = parsedScope.kind === 'account' ? executorIdentityOf(record['executor']) : undefined;
  const unrealizedPnl = finite(record['unrealizedPnl'])
    ?? positions.reduce((sum, position) => sum + position.unrealizedPnl, 0);
  return {
    id,
    scope: parsedScope,
    label,
    asOf: finite(record['asOf']) ?? 0,
    ...(cash === undefined ? {} : { cash }),
    ...(equity === undefined ? {} : { equity }),
    positions,
    ...(executor === undefined ? {} : { executor }),
    exposure: exposureOf(record['exposure'], positions),
    ...(reconciliation.length === 0 ? {} : { reconciliation }),
    realizedPnl: finite(record['realizedPnl']) ?? 0,
    unrealizedPnl,
  };
}

/** 顶层响应。 */
interface ParsedBody {
  readonly portfolios: readonly AssetPortfolio[];
  readonly failures: readonly AssetFailure[];
}

/**
 * 收窄整个响应。
 * @param body - 未知响应体。
 * @returns 结果;顶层形状不符时 undefined。
 */
export function parsePortfolios(body: unknown): ParsedBody | undefined {
  const record = asRecord(body);
  if (record === null || !Array.isArray(record['portfolios'])) return undefined;
  const failures: AssetFailure[] = [];
  if (Array.isArray(record['failures'])) {
    for (const entry of record['failures']) {
      const failure = asRecord(entry);
      const id = text(failure?.['id']);
      const message = text(failure?.['message']);
      if (id !== undefined && message !== undefined) failures.push({ id, message });
    }
  }
  const portfolios: AssetPortfolio[] = [];
  for (const entry of record['portfolios']) {
    const portfolio = parsePortfolio(entry);
    if (portfolio === undefined) {
      const raw = asRecord(entry);
      failures.push({
        id: text(raw?.['id']) ?? 'unknown',
        message: '组合切片形状不符。',
      });
      continue;
    }
    portfolios.push(portfolio);
  }
  return { portfolios, failures };
}

/** 从响应体里取一句可读错误。 */
function messageOf(payload: unknown, fallback: string): string {
  const record = asRecord(payload);
  const message = text(record?.['message']);
  return message ?? fallback;
}

/** 从响应体里取失败码。 */
function codeOf(payload: unknown, fallback: string): string {
  const record = asRecord(payload);
  return text(record?.['code']) ?? fallback;
}

/** 与核心 `shared/session.ts` 的 `enc:` 前缀一致:请求头只接受 ISO-8859-1。 */
function workspaceHeader(value: string): string {
  return /^[\x20-\x7E]*$/.test(value) ? value : `enc:${encodeURIComponent(value)}`;
}

/** 5xx / 限流 / 网络错误才值得让用户点重试。 */
function retryableStatus(status: number): boolean {
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

/**
 * 造一个资产客户端。
 * @param options - fetch、会话与路由。
 * @returns 客户端。
 */
export function createAssetApi(options: AssetApiOptions = {}): AssetApi {
  const basePath = options.basePath ?? '/dsh-invest/trading/portfolios';
  const timeoutMs = options.timeoutMs ?? 10_000;
  const doFetch: FetchLike = options.fetcher
    ?? ((input, init) => fetch(input, init as RequestInit | undefined) as unknown as Promise<FetchResponseLike>);

  const headersOf = (): Record<string, string> => {
    const sessionId = options.sessionId?.();
    const workspace = options.workspace?.();
    return {
      accept: 'application/json',
      ...(sessionId === undefined || sessionId === '' ? {} : { 'x-dsh-invest-session': sessionId }),
      ...(workspace === undefined || workspace === '' ? {} : { 'x-dsh-invest-workspace': workspaceHeader(workspace) }),
    };
  };

  return {
    async read() {
      let response: FetchResponseLike;
      try {
        const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(timeoutMs)
          : undefined;
        response = await doFetch(basePath, {
          method: 'GET',
          headers: headersOf(),
          ...(signal === undefined ? {} : { signal }),
        });
      } catch (error) {
        return {
          ok: false,
          code: 'network',
          message: error instanceof Error ? error.message : String(error),
          retryable: true,
        };
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }
      if (!response.ok) {
        return {
          ok: false,
          code: codeOf(payload, `http-${response.status}`),
          message: messageOf(payload, response.status === 503
            ? '这个部署没有接交易运行时。'
            : `读取资产失败(HTTP ${response.status})`),
          retryable: retryableStatus(response.status),
        };
      }
      const parsed = parsePortfolios(payload);
      if (parsed === undefined) {
        return {
          ok: false,
          code: 'shape',
          message: '组合响应形状不符。',
          retryable: true,
        };
      }
      return { ok: true, portfolios: parsed.portfolios, failures: parsed.failures };
    },
  };
}
