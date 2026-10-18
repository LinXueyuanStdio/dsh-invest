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

/** 三个内置数据源 —— 顺序即设置页里的顺序。 */
export const BUILTIN_PROVIDERS: readonly BuiltinProviderPreset[] = [
  {
    id: 'binance',
    label: 'Binance',
    // 公共数据端点而不是 api.binance.com:后者地域限制更严(见 host/feed/venues)。
    baseUrl: 'https://data-api.binance.vision',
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
}

/** 一个通用数据源(用户自己加的)。 */
export interface CustomProviderSettings {
  id: string;
  label: string;
  /** `GET <urlTemplate>`,占位符见 `renderUrlTemplate`。 */
  urlTemplate: string;
  enabled: boolean;
}

/** 代理设置(只支持 HTTP 代理,见 host/feed/proxy)。 */
export interface ProxySettings {
  enabled: boolean;
  url: string;
}

/** 一份完整的设置。 */
export interface InvestSettings {
  schemaVersion: number;
  proxy: ProxySettings;
  /** 当前数据源的 provider id(不是标的里的 `BINANCE.HOST` 写法)。 */
  activeProvider: string;
  builtins: BuiltinProviderSettings[];
  custom: CustomProviderSettings[];
}

/**
 * 出厂设置。
 *
 * `proxy.url` 给一个示例值而不是空串:空串 + 勾选是「我启用了但没填」,而设置页
 * 需要一个能直接点保存的起点。默认关闭,所以这个值不会自己生效。
 */
export const DEFAULT_SETTINGS: InvestSettings = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  proxy: { enabled: false, url: 'http://127.0.0.1:7890' },
  activeProvider: BUILTIN_PROVIDERS[0]!.id,
  builtins: BUILTIN_PROVIDERS.map((preset) => ({
    id: preset.id,
    label: preset.label,
    baseUrl: preset.baseUrl,
    enabled: true,
  })),
  custom: [],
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
    });
  }
  return custom;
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
 * 规则只有一条:**当前数据源必须是已启用的**。否则用户取消勾选一个正在用的源之后,
 * 图表会指向一个宿主不再服务的 venue —— 而错误会出现在离操作很远的地方(图上一片
 * 空白)。全部禁用时保留一个合法 id,让界面仍能显示「当前」并提示没有可用数据源。
 * @param raw - 请求的 provider id。
 * @param builtins - 规整后的内置源。
 * @param custom - 规整后的自定义源。
 * @returns 生效的 provider id。
 */
function normalizeActive(
  raw: unknown,
  builtins: readonly BuiltinProviderSettings[],
  custom: readonly CustomProviderSettings[],
): string {
  const requested = textOf(raw).toLowerCase();
  const all = [...builtins, ...custom];
  const enabled = all.filter((provider) => provider.enabled);
  if (enabled.some((provider) => provider.id === requested)) return requested;
  if (enabled.length > 0) return enabled[0]!.id;
  if (all.some((provider) => provider.id === requested)) return requested;
  return builtins[0]!.id;
}

/** 深拷贝出厂设置(设置对象会被表单原地改,共享常量不能交给调用方)。 */
function defaultSettings(): InvestSettings {
  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    proxy: { ...DEFAULT_SETTINGS.proxy },
    activeProvider: DEFAULT_SETTINGS.activeProvider,
    builtins: DEFAULT_SETTINGS.builtins.map((provider) => ({ ...provider })),
    custom: [],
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
  return {
    // 版本号由代码决定:让调用方写它等于允许把文件写成一个我们不认识的版本。
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    proxy: normalizeProxy(record['proxy']),
    activeProvider: normalizeActive(record['activeProvider'], builtins, custom),
    builtins,
    custom,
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
