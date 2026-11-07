/**
 * 运行时发现 ccxt 导出的交易所 id 清单。
 *
 * ccxt 是可选依赖:插件本身不能静态 import 它(否则没装 ccxt 的用户连插件都装不上),
 * 所以这里沿用 `venue.ts` 的默认加载器手法 —— 变量说明符让 TypeScript 不解析 ccxt 的
 * 类型、esbuild 也不把它打进产物。
 *
 * 失败语义是「抛一句可读的话」,由调用方只告警:发现失败不该让插件挂掉。
 *
 * @module dsh-invest-provider-ccxt/host/discovery
 */

/** 交易所清单加载器;测试注入,缺省动态 import('ccxt')。 */
export type ExchangeListLoader = () => Promise<unknown>;

/** 默认加载器:说明符是变量,ccxt 因此既不进类型图也不进产物。 */
async function loadCcxtExchanges(): Promise<unknown> {
  // 与 venue 的加载器共用同一个测试缝:E2E 指向 mock 模块时,发现与取数必须看到同一份表。
  const specifier = process.env.DSH_INVEST_CCXT_MODULE ?? 'ccxt';
  return import(specifier);
}

/**
 * 从加载结果里取出承载 exchanges 清单的那一层记录。
 *
 * Node 的 CJS 互操作会把 `module.exports` 挂在 `default` 上,而 ccxt 自己也可能被
 * 直接以命名空间形状加载 —— 两种都要认,否则同一份 ccxt 在不同运行时下行为不同。
 * 返回整层记录而不只是数组:构造函数按交易所 id 挂在同一层上。
 */
function namespaceOf(module: unknown): Record<string, unknown> | undefined {
  if (typeof module !== 'object' || module === null) return undefined;
  const record = module as Record<string, unknown>;
  const interop = record['default'];
  if (typeof interop === 'object' && interop !== null) {
    const table = (interop as Record<string, unknown>)['exchanges'];
    // 仅在确实有这一项时才取它;否则回落到顶层,免得 default 是空壳时误判形状。
    if (table !== undefined) return interop as Record<string, unknown>;
  }
  return record;
}

/**
 * 把 exchanges 清单归一成交易所 id。
 *
 * 只收非空字符串,并 trim、转小写、去重保序:这些 id 会直接变成 venue id 与设置里的
 * 键,大小写或空白差异会注册出两个指向同一交易所的源。
 *
 * @throws 清单不是数组或为空时抛可读错误。
 */
function normalizedIdsOf(table: unknown): readonly string[] {
  if (!Array.isArray(table)) {
    throw new Error('ccxt 没有导出 exchanges 清单(是否已安装 ccxt?)');
  }

  const seen = new Set<string>();
  const ids: string[] = [];
  for (const entry of table as readonly unknown[]) {
    // 单条坏数据不代表整张表不可用:跳过它,别让一个 null 丢掉全部交易所。
    if (typeof entry !== 'string') continue;
    const id = entry.trim().toLowerCase();
    if (id === '' || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }

  // 空清单多半是装错了包或版本过旧;静默返回空数组会让调用方以为「ccxt 只有 curated 五个」。
  if (ids.length === 0) {
    throw new Error('ccxt 的 exchanges 清单里没有可用的交易所 id(是否已安装 ccxt?)');
  }
  return ids;
}

/**
 * 读出 ccxt 的交易所 id 清单。
 *
 * @param load - 清单加载器;缺省动态加载 ccxt。
 * @returns 归一化后的交易所 id 清单。
 * @throws 加载结果形状不认或清单为空时抛可读错误。
 */
export async function discoverExchangeIds(load?: ExchangeListLoader): Promise<readonly string[]> {
  const module = await (load ?? loadCcxtExchanges)();
  return normalizedIdsOf(namespaceOf(module)?.['exchanges']);
}

/** 一个交易所的静态能力(不联网)。 */
export interface CcxtExchangeInfo {
  readonly id: string;
  /** ccxt 原始 timeframe key(1m/1h/1d…),由 catalog 映射成 Vela 写法。 */
  readonly timeframes: readonly string[];
  /** ccxt `has.fetchOHLCV` 是否可用(true 或 'emulated' 都算可用)。 */
  readonly hasFetchOHLCV: boolean;
  /** ccxt `has.sandbox`:能否切 testnet。 */
  readonly sandbox: boolean;
  /**
   * ccxt `has.spot`:交易所是否有现货市场。
   *
   * 只认 ccxt 静态旗标,不联网。旗标缺失时记 false —— 见 {@link perp} 的理由。
   */
  readonly spot: boolean;
  /**
   * ccxt `has.swap`/`has.future`:交易所是否有合约市场。
   *
   * 执行器的市场桶只有 spot/perp 两档,交割合约与永续都归 perp;这与
   * `createCcxtExchangeAdapter` 的探针按 `contract || swap` 认 perp 是同一口径。
   *
   * 两项交易能力都只认**正面**旗标:缺失/未知一律 false。与 `hasFetchOHLCV` 的
   * 保守方向相反,因为两者承诺的东西不同 —— 数据源可以「注册了再试一次」,而
   * `/executors` 列出的每一条都是用户能直接下单的能力,没有证据就列出来,失败会
   * 推迟到真正下单那一刻。
   */
  readonly perp: boolean;
  /** ccxt `requiredCredentials` 里为 true 的字段名。 */
  readonly requiredCredentials: readonly string[];
  /** ccxt 的节流间隔(ms);0 表示未知。 */
  readonly rateLimitMs: number;
  /**
   * 一个可展示的 API origin。
   *
   * 交易所 Key 派生出的数据源卡需要一个 http(s) baseUrl。ccxt 的 `urls.api` 可能
   * 是字符串也可能是按市场分组的对象;取不到时用 `.invalid` 占位(卡片的取数不走
   * 这个 URL,ccxt venue 自己拼端点)。
   */
  readonly apiUrl: string;
}

/**
 * 构造失败时的保守默认。
 *
 * 能力读不到不等于交易所不存在,所以 hasFetchOHLCV 给 true:让调用方去试一次,
 * 比因为元数据缺失就把这个交易所从清单里藏起来好。sandbox 反过来给 false:
 * 谎称支持 testnet 比不提供更糟。交易能力同理给 false:没有 ccxt 旗标就不往
 * `/executors` 里放一条下单时才失败的条目。
 */
function conservativeInfo(id: string): CcxtExchangeInfo {
  return {
    id,
    timeframes: [],
    hasFetchOHLCV: true,
    sandbox: false,
    spot: false,
    perp: false,
    requiredCredentials: [],
    rateLimitMs: 0,
    apiUrl: `https://${id}.ccxt.invalid`,
  };
}

/**
 * 从 ccxt `urls.api` 里挑一个 http(s) 地址。
 * @param id - 交易所 id(占位 URL 用)。
 * @param urls - ccxt 的 urls 对象。
 * @returns 第一个可用的 http(s) 地址,或 `.invalid` 占位。
 */
function apiUrlOf(id: string, urls: unknown): string {
  const fallback = `https://${id}.ccxt.invalid`;
  if (!isRecord(urls)) return fallback;
  const api = urls['api'];
  if (typeof api === 'string' && /^https?:\/\//.test(api)) return api;
  if (!isRecord(api)) return fallback;
  // ccxt 常见形状: { public, private, spot, ... };优先公开/现货,再退回第一个。
  for (const key of ['public', 'spot', 'www', 'default']) {
    const value = api[key];
    if (typeof value === 'string' && /^https?:\/\//.test(value)) return value;
  }
  for (const value of Object.values(api)) {
    if (typeof value === 'string' && /^https?:\/\//.test(value)) return value;
  }
  return fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * 用构造函数实例化一个交易所并读它的静态能力。
 *
 * 不调 loadMarkets:构造函数只填元数据,联网发生在 loadMarkets 里。
 */
function infoOf(id: string, Constructor: unknown): CcxtExchangeInfo {
  // 清单里有 id 而表里没有对应导出(版本差异、构建裁剪),按构造失败处理。
  if (typeof Constructor !== 'function') return conservativeInfo(id);

  try {
    // enableRateLimit 关掉:这里只读元数据,不发请求,限流器没有存在意义。
    const instance: unknown = new (Constructor as new (config: { enableRateLimit: boolean }) => unknown)({
      enableRateLimit: false,
    });
    if (!isRecord(instance)) return conservativeInfo(id);

    // has 在个别交易所上缺省;缺省当作「没有这项能力」,不是构造失败。
    const has = isRecord(instance['has']) ? instance['has'] : {};
    const timeframes = isRecord(instance['timeframes'])
      ? Object.keys(instance['timeframes']).filter((key) => key.trim() !== '')
      : [];
    const credentials = instance['requiredCredentials'];
    const requiredCredentials = isRecord(credentials)
      ? Object.keys(credentials).filter((key) => credentials[key] === true)
      : [];

    const rawRateLimit = instance['rateLimit'];
    const rateLimitMs = typeof rawRateLimit === 'number' && Number.isFinite(rawRateLimit) && rawRateLimit >= 0
      ? rawRateLimit
      : 0;

    return {
      id,
      timeframes,
      hasFetchOHLCV: has['fetchOHLCV'] === true || has['fetchOHLCV'] === 'emulated',
      sandbox: has['sandbox'] === true,
      spot: has['spot'] === true,
      perp: has['swap'] === true || has['future'] === true,
      requiredCredentials,
      rateLimitMs,
      apiUrl: apiUrlOf(id, instance['urls']),
    };
  } catch {
    // 属性可能是 getter,读它们同样可能抛错;一个交易所的问题只该让它自己那一条变保守。
    return conservativeInfo(id);
  }
}

/**
 * 读出全部交易所及其静态能力。
 *
 * @param load - 清单加载器;缺省动态加载 ccxt。
 * @returns 每条都带静态能力的交易所清单,顺序与 id 清单一致。
 * @throws 加载结果形状不认或清单为空时抛与 `discoverExchangeIds` 相同的错误。
 */
export async function discoverExchanges(load?: ExchangeListLoader): Promise<readonly CcxtExchangeInfo[]> {
  const module = await (load ?? loadCcxtExchanges)();
  const namespace = namespaceOf(module) ?? {};
  const ids = normalizedIdsOf(namespace['exchanges']);
  return ids.map((id) => infoOf(id, namespace[id]));
}
