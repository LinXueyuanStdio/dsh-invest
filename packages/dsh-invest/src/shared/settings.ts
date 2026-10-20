/**
 * 数据源设置的**纯模型** —— 双半共享(host 落盘、浏览器读表单)。
 *
 * 为什么是一份 `normalizeSettings(raw: unknown)` 而不是 schemastery:这份设置要
 * 经 HTTP 来回(设置对话框 PUT、图表 GET),而不可信的输入**永远不能抛错** ——
 * 一个手改坏的 settings.json 不该让插件装不上,也不该让设置页打不开。所以入口
 * 只有一个函数:任何形状的输入都折成一份完整、可用的设置,坏值逐字段退回默认。
 *
 * 字段名的运行时真源也在这里:`BUILTIN_PROVIDERS` 的 id 同时是
 *   · 设置里的 provider id;
 *   · 宿主 `/dsh-invest/data/:venue/bars` 的 venue;
 *   · 图表里的标的写法 `BINANCE.HOST:BTCUSDT` 的前半段。
 * 三处指的是同一个字符串,所以只能有一份字面量。
 *
 * @module dsh-invest/shared/settings
 */

/** 设置的 schema 版本。读到的旧版本一律按当前版本规整(只增不改的字段才有意义)。 */
export const SETTINGS_SCHEMA_VERSION = 1;

/** 一个内置数据源的出厂值。 */
export interface BuiltinProviderPreset {
  /** provider id;同时是 venue 与标的里的 provider 段。 */
  readonly id: string;
  /** 默认显示名。 */
  readonly label: string;
  /** 默认接口地址(只含 origin,路径由 venue 自己拼)。 */
  readonly baseUrl: string;
}

/** 内置数据源 —— 顺序即设置页里的顺序。 */
export const BUILTIN_PROVIDERS: readonly BuiltinProviderPreset[] = [
  {
    id: 'binance',
    label: 'Binance',
    // 公共数据端点而不是 api.binance.com:后者地域限制更严(见 host/feed/venues)。
    baseUrl: 'https://data-api.binance.vision',
  },
  {
    id: 'binance-testnet',
    label: 'Binance Testnet',
    baseUrl: 'https://testnet.binance.vision',
  },
  {
    /*
     * id 里没有连字符是**硬约束**,不是风格:`BINANCEFUTURES.HOST:BTCUSDT` 要经过
     * Vela 的标的解析,而它的 provider 段只认 `[A-Za-z0-9_.]`(见
     * `@luxalgo/vela` 的 parseSymbol)。带连字符的 id 会让整串被当成 ticker,图直接
     * 取不到数。执行器用同一个 id,免得账户卡片与设置页指的不是同一个源。
     */
    id: 'binancefutures',
    label: 'Binance 永续合约',
    // USDⓈ-M 永续的公开行情;spot 的 data-api 镜像不提供 fapi。
    baseUrl: 'https://fapi.binance.com',
  },
  {
    id: 'coinbase',
    label: 'Coinbase',
    baseUrl: 'https://api.exchange.coinbase.com',
  },
  {
    id: 'hyperliquid',
    label: 'Hyperliquid',
    baseUrl: 'https://api.hyperliquid.xyz',
  },
];

/**
 * 浏览器直连(Vela 自带 provider)的出厂项。
 *
 * 它们与内置宿主源**同名但不同路**:`binance` 是宿主 `BINANCE.HOST`,这里是
 * 浏览器直连 `BINANCE`。设置里用 `direct:` 前缀把两者分开,图表标的不带 `.HOST`。
 */
export const DIRECT_PROVIDERS: readonly BuiltinProviderPreset[] = [
  { id: 'binance', label: 'Binance', baseUrl: 'https://api.binance.com' },
  { id: 'coinbase', label: 'Coinbase', baseUrl: 'https://api.exchange.coinbase.com' },
  { id: 'hyperliquid', label: 'Hyperliquid', baseUrl: 'https://api.hyperliquid.xyz' },
];

/** 一个浏览器直连源。 */
export interface DirectProviderSettings {
  id: string;
  label: string;
  enabled: boolean;
}

/** 直连 provider 的 activeProvider 前缀。 */
export const DIRECT_PREFIX = 'direct:';

/** 自定义 provider id 的形状:小写字母开头,便于直接当 URL 段与标的段。 */
const CUSTOM_ID = /^[a-z][a-z0-9_-]{0,23}$/;

/** 自定义数据源上限:设置文件是用户可手改的,这里给一个可校验的上界。 */
export const MAX_CUSTOM_PROVIDERS = 24;

/**
 * 一个值能不能当自定义 provider 的 id。
 *
 * 与 `normalizeSettings` 用同一条规则:对话框在保存前先拦一次,用户不必等到
 * 宿主把那一项丢掉才发现 id 写错了。
 * @param value - 待检查的 id。
 * @returns 合法时为 true。
 */
export function isCustomProviderId(value: string): boolean {
  return CUSTOM_ID.test(value);
}

/** 一个内置数据源的**用户可改**部分。 */
export interface BuiltinProviderSettings {
  id: string;
  label: string;
  baseUrl: string;
  enabled: boolean;
  /** 这个源自己的代理选择;缺省跟随全局。 */
  proxy: ProviderProxySettings;
}

/** 一个通用数据源(用户自己加的)。 */
export interface CustomProviderSettings {
  id: string;
  label: string;
  /** `GET <urlTemplate>`,占位符见 `renderUrlTemplate`。 */
  urlTemplate: string;
  enabled: boolean;
  /** 这个源自己的代理选择;缺省跟随全局。 */
  proxy: ProviderProxySettings;
}

/** 代理设置(只支持 HTTP 代理,见 host/feed/proxy)。 */
export interface ProxySettings {
  enabled: boolean;
  url: string;
}

/** 单个宿主数据源如何选代理。 */
export type ProviderProxyMode = 'global' | 'none' | 'custom';

/** 一个宿主数据源的代理设置。 */
export interface ProviderProxySettings {
  /** 跟随全局、不使用、或使用下面的自定义地址。 */
  mode: ProviderProxyMode;
  /** 仅 `mode === 'custom'` 时使用。 */
  url: string;
}

/** 通用界面偏好。 */
export interface GeneralSettings {
  /** 紧凑模式:减小图表 header 与画布之间的间距。 */
  compact: boolean;
}

/** 回放偏好。 */
export interface ReplaySettings {
  /** 播放间隔(ms);250–5000。 */
  intervalMs: number;
  /** 开始回放后立即自动播放。 */
  autoPlay: boolean;
  /** 回放时显示 Vela 的水印/状态提示。 */
  watermark: boolean;
}

/** 一份完整的设置。 */
export interface InvestSettings {
  general: GeneralSettings;
  replay: ReplaySettings;
  schemaVersion: number;
  proxy: ProxySettings;
  /** 当前数据源的 provider id(不是标的里的 `BINANCE.HOST` 写法)。 */
  activeProvider: string;
  builtins: BuiltinProviderSettings[];
  custom: CustomProviderSettings[];
  direct: DirectProviderSettings[];
}

/**
 * 出厂设置。
 *
 * `proxy.url` 给一个示例值而不是空串:空串 + 勾选是「我启用了但没填」,而设置页
 * 需要一个能直接点保存的起点。默认关闭,所以这个值不会自己生效。
 */
export const DEFAULT_GENERAL: GeneralSettings = {
  compact: false,
};

export const DEFAULT_REPLAY: ReplaySettings = {
  intervalMs: 1000,
  autoPlay: false,
  watermark: true,
};

export const DEFAULT_SETTINGS: InvestSettings = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  general: { ...DEFAULT_GENERAL },
  replay: { ...DEFAULT_REPLAY },
  proxy: { enabled: false, url: 'http://127.0.0.1:7890' },
  activeProvider: BUILTIN_PROVIDERS[0]!.id,
  builtins: BUILTIN_PROVIDERS.map((preset) => ({
    id: preset.id,
    label: preset.label,
    baseUrl: preset.baseUrl,
    enabled: true,
    proxy: { mode: 'global', url: '' },
  })),
  custom: [],
  direct: DIRECT_PROVIDERS.map((preset) => ({
    id: preset.id,
    label: preset.label,
    enabled: true,
  })),
};

/** 把任意值收成普通对象;其余形状(含数组)返回 undefined。 */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

/** 非空字符串(trim 后);其它值给空串。 */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 布尔开关:只认真正的 `true`/`false`,其余退回缺省。 */
function flagOf(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * 一个值是不是 http(s) URL。
 *
 * 数据源的 `baseUrl`/`urlTemplate` 与代理地址共用它:拼进请求的一律先过这里,
 * 免得 `file://` 或一个拼错的字符串悄悄进到出站请求里。
 * @param value - 待检查的值。
 * @returns 是 http/https 绝对 URL 时为 true。
 */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** 读一个 URL 字段:空/非法时退回 `fallback`。 */
function urlOf(value: unknown, fallback: string): string {
  const candidate = textOf(value).replace(/\/+$/, '');
  return candidate !== '' && isHttpUrl(candidate) ? candidate : fallback;
}

/** 一个源缺省的代理选择:跟随全局。 */
export const DEFAULT_PROVIDER_PROXY: ProviderProxySettings = { mode: 'global', url: '' };

/** 规整单个源的代理设置。 */
function normalizeProviderProxy(raw: unknown): ProviderProxySettings {
  const item = asRecord(raw);
  if (item === undefined) return { ...DEFAULT_PROVIDER_PROXY };
  const mode = item['mode'];
  return {
    mode: mode === 'none' || mode === 'custom' || mode === 'global' ? mode : 'global',
    url: textOf(item['url']),
  };
}

/** 规整内置数据源:每一项都从出厂值出发,只接受合法的覆盖值。 */
function normalizeBuiltins(raw: unknown): BuiltinProviderSettings[] {
  const entries = Array.isArray(raw) ? raw : [];
  return BUILTIN_PROVIDERS.map((preset) => {
    // 同一个 id 出现多次时取第一条:后面的重复项是没有意义的手改残留。
    const item = entries
      .map((entry) => asRecord(entry))
      .find((entry) => entry !== undefined && textOf(entry['id']).toLowerCase() === preset.id);
    const label = item === undefined ? '' : textOf(item['label']);
    return {
      id: preset.id,
      label: label === '' ? preset.label : label,
      baseUrl: urlOf(item?.['baseUrl'], preset.baseUrl),
      enabled: flagOf(item?.['enabled'], true),
      proxy: normalizeProviderProxy(item?.['proxy']),
    };
  });
}

/** 规整自定义数据源:id 非法、与内置重名、重复的一律丢弃。 */
function normalizeCustom(raw: unknown): CustomProviderSettings[] {
  const entries = Array.isArray(raw) ? raw : [];
  const seen = new Set(BUILTIN_PROVIDERS.map((preset) => preset.id));
  const custom: CustomProviderSettings[] = [];
  for (const entry of entries) {
    if (custom.length >= MAX_CUSTOM_PROVIDERS) break;
    const item = asRecord(entry);
    if (item === undefined) continue;
    const id = textOf(item['id']).toLowerCase();
    if (!CUSTOM_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    const label = textOf(item['label']);
    const urlTemplate = urlOf(item['urlTemplate'], '');
    // 没有可用地址的条目留下只会是一个「启用了但取不到数」的死开关。
    if (urlTemplate === '') continue;
    custom.push({
      id,
      label: label === '' ? id : label,
      urlTemplate,
      enabled: flagOf(item['enabled'], true),
      proxy: normalizeProviderProxy(item['proxy']),
    });
  }
  return custom;
}

/** 规整浏览器直连源:只认三个内置 id;其余手改项丢弃。 */
function normalizeDirect(raw: unknown): DirectProviderSettings[] {
  const entries = Array.isArray(raw) ? raw : [];
  return DIRECT_PROVIDERS.map((preset) => {
    const item = entries
      .map((entry) => asRecord(entry))
      .find((entry) => entry !== undefined && textOf(entry['id']).toLowerCase() === preset.id);
    const label = item === undefined ? '' : textOf(item['label']);
    return {
      id: preset.id,
      label: label === '' ? preset.label : label,
      enabled: flagOf(item?.['enabled'], true),
    };
  });
}

/** 规整通用偏好。 */
function normalizeGeneral(raw: unknown): GeneralSettings {
  const item = asRecord(raw);
  return { compact: flagOf(item?.['compact'], DEFAULT_GENERAL.compact) };
}

/** 规整回放偏好:数字夹在合理范围,布尔只认真值。 */
function normalizeReplay(raw: unknown, legacyInterval: unknown): ReplaySettings {
  const item = asRecord(raw);
  const interval = item?.['intervalMs'] ?? legacyInterval;
  return {
    intervalMs: typeof interval === 'number' && Number.isFinite(interval)
      ? Math.max(250, Math.min(5000, Math.round(interval)))
      : DEFAULT_REPLAY.intervalMs,
    autoPlay: flagOf(item?.['autoPlay'], DEFAULT_REPLAY.autoPlay),
    watermark: flagOf(item?.['watermark'], DEFAULT_REPLAY.watermark),
  };
}

/** 规整代理:enabled 只认布尔;url 保留原文(合法性由使用方判断并告警)。 */
function normalizeProxy(raw: unknown): ProxySettings {
  const item = asRecord(raw);
  // 缺字段(老文件/空 body)用出厂示例;字段在但被清空则保留空串 —— 后者是用户
  // 明确清掉的动作,替它填回去会让「取消代理地址」看起来没生效。
  if (item === undefined) return { ...DEFAULT_SETTINGS.proxy };
  return {
    enabled: flagOf(item['enabled'], DEFAULT_SETTINGS.proxy.enabled),
    url: textOf(item['url']),
  };
}

/**
 * 选择当前数据源。
 *
 * 规则只有一条:**当前数据源必须是已启用的**。宿主源用裸 id,浏览器直连用
 * `direct:<id>`;两者同名但不同路,不能混。全部禁用时保留一个合法 id,让界面
 * 仍能显示「当前」并提示没有可用数据源。
 * @param raw - 请求的 provider id。
 * @param builtins - 规整后的宿主内置源。
 * @param custom - 规整后的自定义宿主源。
 * @param direct - 规整后的浏览器直连源。
 * @returns 生效的 provider id。
 */
function normalizeActive(
  raw: unknown,
  builtins: readonly BuiltinProviderSettings[],
  custom: readonly CustomProviderSettings[],
  direct: readonly DirectProviderSettings[],
): string {
  const requested = textOf(raw).toLowerCase();
  const host = [...builtins, ...custom];
  const directIds = direct.map((provider) => `${DIRECT_PREFIX}${provider.id}`);
  const allIds = [...host.map((provider) => provider.id), ...directIds];
  const enabledIds = [
    ...host.filter((provider) => provider.enabled).map((provider) => provider.id),
    ...direct.filter((provider) => provider.enabled).map((provider) => `${DIRECT_PREFIX}${provider.id}`),
  ];
  if (enabledIds.includes(requested)) return requested;
  if (enabledIds.length > 0) return enabledIds[0]!;
  if (allIds.includes(requested)) return requested;
  return builtins[0]!.id;
}

/** 深拷贝出厂设置/** 深拷贝出厂设置(设置对象会被表单原地改,共享常量不能交给调用方)。 */
function defaultSettings(): InvestSettings {
  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    general: { ...DEFAULT_GENERAL },
  replay: { ...DEFAULT_REPLAY },
    proxy: { ...DEFAULT_SETTINGS.proxy },
    activeProvider: DEFAULT_SETTINGS.activeProvider,
    builtins: DEFAULT_SETTINGS.builtins.map((provider) => ({ ...provider })),
    custom: [],
    direct: DEFAULT_SETTINGS.direct.map((provider) => ({ ...provider })),
  };
}

/**
 * 把任意输入规整成一份完整设置。**永不抛错**。
 * @param raw - 磁盘上的 JSON、HTTP 请求体,或 `undefined`。
 * @returns 完整且可用的设置;不可用的字段逐项退回默认值。
 */
export function normalizeSettings(raw: unknown): InvestSettings {
  const record = asRecord(raw);
  if (record === undefined) return defaultSettings();
  const builtins = normalizeBuiltins(record['builtins']);
  const custom = normalizeCustom(record['custom']);
  const direct = normalizeDirect(record['direct']);
  return {
    // 版本号由代码决定:让调用方写它等于允许把文件写成一个我们不认识的版本。
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    general: normalizeGeneral(record['general']),
    replay: normalizeReplay(record['replay'], asRecord(record['general'])?.['replayIntervalMs']),
    proxy: normalizeProxy(record['proxy']),
    activeProvider: normalizeActive(record['activeProvider'], builtins, custom, direct),
    builtins,
    custom,
    direct,
  };
}

/**
 * 数据源在图表里的 provider 名:`binance` → `BINANCE.HOST`。
 * @param providerId - 设置里的 provider id。
 * @returns 标的的 provider 段。
 */
export function hostProviderLabel(providerId: string): string {
  return `${providerId.toUpperCase()}.HOST`;
}

/** activeProvider 是不是浏览器直连。 */
export function isDirectProvider(providerId: string): boolean {
  return providerId.startsWith(DIRECT_PREFIX);
}

/**
 * 把 activeProvider 变成图表标的的 provider 段。
 *
 * `binance` → `BINANCE.HOST`(宿主),`direct:binance` → `BINANCE`(浏览器直连)。
 * @param providerId - 设置里的 activeProvider。
 * @returns 标的的 provider 段。
 */
export function providerSymbol(providerId: string): string {
  return isDirectProvider(providerId)
    ? providerId.slice(DIRECT_PREFIX.length).toUpperCase()
    : hostProviderLabel(providerId);
}

/** 一个宿主源最终使用的代理(解析 global/none/custom)。 */
export function providerProxyOf(
  settings: InvestSettings,
  provider: { readonly proxy: ProviderProxySettings },
): ProxySettings {
  if (provider.proxy.mode === 'none') return { enabled: false, url: '' };
  if (provider.proxy.mode === 'custom') {
    return { enabled: provider.proxy.url.trim() !== '', url: provider.proxy.url };
  }
  return settings.proxy;
}

/** 取宿主源(内置或自定义)的配置;直连源返回 undefined。 */
export function hostProviderOf(
  settings: InvestSettings,
  providerId: string,
): BuiltinProviderSettings | CustomProviderSettings | undefined {
  return settings.builtins.find((provider) => provider.id === providerId)
    ?? settings.custom.find((provider) => provider.id === providerId);
}
