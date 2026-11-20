/**
 * 设置与更新检查的浏览器侧 HTTP 客户端。
 *
 * 与 `shell.ts` 里的文档客户端同一条纪律:请求头里的会话 id 在**调用时**读(不是
 * 构造时),响应先做形状再证、失败折成一句可读的 Error。区别是这里**不**做回滚或
 * 乐观回显 —— 设置对话框是「保存后以宿主返回的为准」:宿主会规整(非法值退回默认),
 * 客户端不重复实现那套规则,否则两边迟早分叉。
 *
 * `normalizeSettings` 仍然在读取时再跑一次:它只保证「客户端拿到的永远是一份完整
 * 设置」,不改变宿主已经做出的决定。
 *
 * @module dsh-invest/client/settings-api
 */

import type { UpdateCheckResult } from '../shared/about.ts';
import { normalizeSettings, type InvestSettings, type ProxySettings } from '../shared/settings.ts';
import type { ProxyTestResult } from '../host/feed/egress.ts';
import type { PluginIcon, PluginLink, PluginSourceInfo, ProviderVenueInfo } from '../shared/sources.ts';
import type { ProviderVenueCapabilities } from '../shared/venue-clock.ts';
import { normalizeVenueClock } from '../shared/venue-clock.ts';
import type { VenueCaps } from '../shared/invest/projection.ts';
import type { LocalizedText } from '../shared/locale.ts';
import { withSessionHeader } from './session.ts';
import type { FetchLike, FetchResponseLike } from './shell.ts';

/** 读一条 `venue` 的能力声明；三个布尔都认才收。 */
function capabilitiesOf(value: unknown): ProviderVenueCapabilities | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const enumerate = record['enumerate'];
  const stream = record['stream'];
  const symbolInfo = record['symbolInfo'];
  if (typeof enumerate !== 'boolean' || typeof stream !== 'boolean' || typeof symbolInfo !== 'boolean') {
    return undefined;
  }
  return { enumerate, stream, symbolInfo };
}

/** `VenueCaps` 的七个切面键。 */
const CAP_KEYS = ['catalog', 'history', 'snapshot', 'stream', 'lake', 'execution', 'detail'] as const;

/**
 * 读一份 `caps` 投影。
 *
 * 它是**纯 JSON**：函数（`stream.connKey`）已经被序列化丢掉，所以客户端只做
 * 「七个键里哪些是普通对象」的形状校验，内部字段原样交给消费者。坏项逐条丢，
 * 一个坏切面不该连累整条 venue —— 消费者拿不到 caps 时会回退到布尔能力。
 * @param value - 响应里的 `source.venue.caps`。
 * @returns 能力投影；一个可认的切面都没有时 undefined。
 */
function capsOf(value: unknown): VenueCaps | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const caps: Record<string, unknown> = {};
  for (const key of CAP_KEYS) {
    const facet = record[key];
    if (typeof facet === 'object' && facet !== null && !Array.isArray(facet)) {
      caps[key] = { ...(facet as Record<string, unknown>) };
    }
  }
  return Object.keys(caps).length === 0 ? undefined : caps as VenueCaps;
}

/**
 * 读一条 `venue` 投影。
 *
 * 只认能画图的最小形状:id 非空、timeframes 是至少一项的字符串数组。缺
 * `maxLimit` 时用 0(宿主读侧只会用它做提示);`markets` / `defaultMarket` 是
 * 多市场 venue 的 family 来源,原样收下(推导见 `chart/venue-market.ts`)。
 * 形状不认就**整条丢掉** —— 一个坏 venue 不该让设置页连带失败。
 * @param value - 响应里的 `source.venue`。
 * @returns 投影;形状不认时 undefined。
 */
function venueInfoOf(value: unknown): ProviderVenueInfo | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const id = typeof record['id'] === 'string' ? record['id'].trim() : '';
  if (id === '' || !Array.isArray(record['timeframes'])) return undefined;
  const timeframes = record['timeframes']
    .filter((one): one is string => typeof one === 'string' && one.trim() !== '');
  if (timeframes.length === 0) return undefined;
  const maxLimit = typeof record['maxLimit'] === 'number' && Number.isFinite(record['maxLimit'])
    ? record['maxLimit']
    : 0;
  const clock = normalizeVenueClock(record['clock']);
  const symbolIcon = typeof record['symbolIcon'] === 'string' && record['symbolIcon'].trim() !== ''
    ? record['symbolIcon'].trim()
    : undefined;
  const capabilities = capabilitiesOf(record['capabilities']);
  const caps = capsOf(record['caps']);
  const displayName = localizedOf(record['displayName']);
  const requiresApiKey = record['requiresApiKey'] === true ? true : undefined;
  /*
   * 多市场 venue 的市场轴。坏项/空串逐条丢掉,但**不**因为一条坏键就丢整份 venue:
   * 缺省的 `defaultMarket` 仍能解析出 family,丢整份会让这个源彻底不能画图。
   */
  const markets = Array.isArray(record['markets'])
    ? record['markets'].filter((one): one is string => typeof one === 'string' && one.trim() !== '')
    : [];
  const defaultMarket = typeof record['defaultMarket'] === 'string' && record['defaultMarket'].trim() !== ''
    ? record['defaultMarket'].trim()
    : undefined;
  const ticks = ticksOf(record['ticks']);
  return {
    id,
    timeframes,
    maxLimit,
    ...(displayName === undefined ? {} : { displayName }),
    ...(requiresApiKey === undefined ? {} : { requiresApiKey }),
    ...(markets.length === 0 ? {} : { markets }),
    ...(defaultMarket === undefined ? {} : { defaultMarket }),
    ...(ticks === undefined ? {} : { ticks }),
    ...(clock === undefined ? {} : { clock }),
    ...(symbolIcon === undefined ? {} : { symbolIcon }),
    ...(capabilities === undefined ? {} : { capabilities }),
    ...(caps === undefined ? {} : { caps }),
  };
}

/** 每市场最小变动；键必须是非空字符串，值必须是两个正数。 */
function ticksOf(value: unknown): Readonly<Record<string, { readonly price: number; readonly amount: number }>> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const out: Record<string, { readonly price: number; readonly amount: number }> = {};
  for (const [market, raw] of Object.entries(value as Record<string, unknown>)) {
    if (market.trim() === '' || typeof raw !== 'object' || raw === null) continue;
    const tick = raw as Record<string, unknown>;
    const price = typeof tick['price'] === 'number' && Number.isFinite(tick['price']) && tick['price'] > 0 ? tick['price'] : undefined;
    const amount = typeof tick['amount'] === 'number' && Number.isFinite(tick['amount']) && tick['amount'] > 0 ? tick['amount'] : undefined;
    if (price === undefined || amount === undefined) continue;
    out[market] = { price, amount };
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/** 读一段双语文案；两语都非空才收。 */
function localizedOf(value: unknown): LocalizedText | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const zh = record['zh'];
  const en = record['en'];
  return typeof zh === 'string' && typeof en === 'string' && zh.trim() !== '' && en.trim() !== ''
    ? { zh, en }
    : undefined;
}

/** 读一个图标；不认的形状丢掉（图标是展示面，不该拖垮整条源）。 */
function iconOf(value: unknown): PluginIcon | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  if (record['kind'] === 'builtin' && typeof record['id'] === 'string' && record['id'].trim() !== '') {
    return { kind: 'builtin', id: record['id'] };
  }
  if (record['kind'] === 'svg' && typeof record['viewBox'] === 'string' && typeof record['body'] === 'string') {
    return { kind: 'svg', viewBox: record['viewBox'], body: record['body'] };
  }
  return undefined;
}

/** 读外链列表；坏项逐条丢弃。 */
function linksOf(value: unknown): readonly PluginLink[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const links: PluginLink[] = [];
  for (const one of value) {
    if (typeof one !== 'object' || one === null) continue;
    const record = one as Record<string, unknown>;
    const rel = record['rel'];
    const url = record['url'];
    if (rel !== 'homepage' && rel !== 'docs' && rel !== 'api-key' && rel !== 'support' && rel !== 'status') continue;
    if (typeof url !== 'string' || url.trim() === '') continue;
    const mode = record['mode'] === 'live' || record['mode'] === 'testnet' ? record['mode'] : undefined;
    const label = localizedOf(record['label']);
    links.push({ rel, url, ...(mode === undefined ? {} : { mode }), ...(label === undefined ? {} : { label }) });
  }
  return links.length === 0 ? undefined : links;
}

/** 设置面的读取/保存/更新检查。 */
export interface SettingsApi {
  /** 读当前工作区的设置(宿主不可用时 reject)。 */
  read(): Promise<InvestSettings>;
  /** 保存设置;返回宿主规整后的那一份。 */
  write(settings: InvestSettings): Promise<InvestSettings>;
  /** 读取其他 DSH 插件注册的数据源元数据。 */
  listSources(): Promise<readonly PluginSourceInfo[]>;
  /**
   * 检查更新。**网络/HTTP 失败**会 reject;检查本身失败(上游读不到版本)以
   * `ok:false` 的结果返回 —— 前者是「请求没成」,后者是「检查有结论」。
   */
  checkUpdate(): Promise<UpdateCheckResult>;
  /**
   * 用一份**尚未保存**的代理草稿测一次出站。地址非法/请求不成会 reject;
   * 测通了但上游拒答以 `ok:false` 返回。
   */
  testProxy(proxy: ProxySettings): Promise<ProxyTestResult>;
}

/** 构造参数。 */
export interface SettingsApiOptions {
  /** 注入 fetch(测试/壳)。 */
  readonly fetchImpl?: FetchLike;
  /** 单次请求时限;缺省 10 秒。 */
  readonly timeoutMs?: number;
}

/** 与文档客户端同一个缺省时限。 */
const DEFAULT_TIMEOUT_MS = 10_000;

/** 把一段 JSON 收成普通对象;失败/不是对象时 null。 */
async function jsonOf(response: FetchResponseLike): Promise<Record<string, unknown> | null> {
  try {
    const body = await response.json();
    return typeof body === 'object' && body !== null && !Array.isArray(body)
      ? body as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

/** 从扁平 `{message}` 或 `{error:{message}}` 信封里取说明。 */
function messageOf(body: Record<string, unknown> | null): string | undefined {
  if (body === null) return undefined;
  if (typeof body['message'] === 'string') return body['message'];
  const error = body['error'];
  if (typeof error === 'object' && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return undefined;
}

/** 从 `{settings}` 里取设置;缺失时抛一句形状错误。 */
function settingsOf(body: Record<string, unknown> | null): InvestSettings {
  const settings = body?.['settings'];
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    throw new Error('设置响应形状不符:缺 settings 对象。');
  }
  return normalizeSettings(settings);
}

/** 把 `{ok:false,...}` 折成可显示的结果;字段不合法时给一句兜底说明。 */
function updateOf(body: Record<string, unknown>): UpdateCheckResult {
  const current = typeof body['current'] === 'string' ? body['current'] : '';
  if (body['ok'] !== true) {
    return {
      ok: false,
      current,
      message: typeof body['message'] === 'string' ? body['message'] : '检查更新失败。',
    };
  }
  const latest = typeof body['latest'] === 'string' ? body['latest'] : undefined;
  const url = typeof body['url'] === 'string' ? body['url'] : undefined;
  return {
    ok: true,
    current,
    ...(latest === undefined ? {} : { latest }),
    ...(url === undefined ? {} : { url }),
    upToDate: body['upToDate'] === true,
    ...(typeof body['checkedAt'] === 'number' ? { checkedAt: body['checkedAt'] } : {}),
  };
}

/**
 * 造设置客户端。
 * @param options - 注入面。
 * @returns 客户端。
 */
export function createSettingsApi(options: SettingsApiOptions = {}): SettingsApi {
  const doFetch: FetchLike = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    async read() {
      const response = await doFetch('/dsh-invest/settings', {
        method: 'GET',
        headers: withSessionHeader(),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await jsonOf(response);
      if (!response.ok) {
        throw new Error(messageOf(body) ?? `读取设置失败(HTTP ${response.status})`);
      }
      return settingsOf(body);
    },

    async write(settings) {
      const response = await doFetch('/dsh-invest/settings', {
        method: 'PUT',
        headers: withSessionHeader({ 'content-type': 'application/json' }),
        body: JSON.stringify(settings),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await jsonOf(response);
      if (!response.ok) {
        throw new Error(messageOf(body) ?? `保存设置失败(HTTP ${response.status})`);
      }
      return settingsOf(body);
    },

    async listSources(): Promise<readonly PluginSourceInfo[]> {
      const response = await doFetch('/dsh-invest/sources', {
        method: 'GET',
        headers: withSessionHeader(),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await jsonOf(response);
      if (!response.ok) {
        throw new Error(messageOf(body) ?? `读取插件数据源失败(HTTP ${response.status})`);
      }
      const sources = body?.['sources'];
      if (!Array.isArray(sources)) throw new Error('插件数据源响应形状不符:缺 sources 数组。');
      return sources
        .filter((value): value is Record<string, unknown> => typeof value === 'object' && value !== null)
        .map((value): PluginSourceInfo => {
          const venue = venueInfoOf(value['venue']);
          const id = typeof value['id'] === 'string' ? value['id'] : '';
          const label = localizedOf(value['label']);
          const description = localizedOf(value['description']);
          const icon = iconOf(value['icon']);
          const links = linksOf(value['links']);
          const defaultInstrument = typeof value['defaultInstrument'] === 'string' && value['defaultInstrument'].trim() !== ''
            ? value['defaultInstrument']
            : undefined;
          const aliases = Array.isArray(value['aliases'])
            ? value['aliases'].filter((one): one is string => typeof one === 'string' && one.trim() !== '')
            : [];
          return {
            id,
            label: label ?? { zh: id, en: id },
            ...(description === undefined ? {} : { description }),
            ...(icon === undefined ? {} : { icon }),
            ...(links === undefined ? {} : { links }),
            ...(defaultInstrument === undefined ? {} : { defaultInstrument }),
            ...(aliases.length === 0 ? {} : { aliases }),
            ...(value['builtin'] === true ? { builtin: true } : {}),
            ...(value['dynamicScreen'] === true ? { dynamicScreen: true } : {}),
            ...(typeof value['assetClass'] === 'string' ? { assetClass: value['assetClass'] as PluginSourceInfo['assetClass'] } : {}),
            ...(typeof value['marketType'] === 'string' ? { marketType: value['marketType'] as PluginSourceInfo['marketType'] } : {}),
            ...(typeof value['plugin'] === 'string' ? { plugin: value['plugin'] } : {}),
            ...(typeof value['order'] === 'number' ? { order: value['order'] } : {}),
            ...(venue === undefined ? {} : { venue }),
          };
        })
        .filter((source) => source.id !== '');
    },

    async checkUpdate() {
      const response = await doFetch('/dsh-invest/update-check', {
        method: 'GET',
        headers: withSessionHeader(),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await jsonOf(response);
      if (!response.ok) {
        throw new Error(messageOf(body) ?? `检查更新失败(HTTP ${response.status})`);
      }
      if (body === null) throw new Error('检查更新失败:响应不是 JSON 对象。');
      return updateOf(body);
    },

    async testProxy(proxy) {
      const response = await doFetch('/dsh-invest/settings/proxy-test', {
        method: 'POST',
        headers: withSessionHeader({ 'content-type': 'application/json' }),
        body: JSON.stringify(proxy),
        // 代理测试本身要等一条 CONNECT+TLS;10 秒的请求时限会把慢代理误报成失败。
        signal: AbortSignal.timeout(Math.max(timeoutMs, 20_000)),
      });
      const body = await jsonOf(response);
      if (!response.ok) {
        throw new Error(messageOf(body) ?? `代理测试失败(HTTP ${response.status})`);
      }
      if (body === null || typeof body['ok'] !== 'boolean') {
        throw new Error('代理测试响应形状不符。');
      }
      return {
        ok: body['ok'],
        target: typeof body['target'] === 'string' ? body['target'] : '',
        latencyMs: typeof body['latencyMs'] === 'number' ? body['latencyMs'] : 0,
        ...(typeof body['status'] === 'number' ? { status: body['status'] } : {}),
        ...(typeof body['message'] === 'string' ? { message: body['message'] } : {}),
      };
    },
  };
}
