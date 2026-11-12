/**
 * 通用 ccxt 交易所适配器：把一把 API Key 折成「能力 → 账户卡/数据源卡 → venue」。
 *
 * 核心的 `ExchangeAdapter` 只问三件事：能不能用（probe）、该建哪些卡（cards）、
 * 卡怎么变成行情源（venue）。ccxt 的 `requiredCredentials` / `has.sandbox` /
 * `fetchBalance` 正好覆盖这三件事，所以 104 个交易所共用同一份实现，差异全部来自
 * 发现阶段读到的静态能力。
 *
 * @module dsh-invest-provider-ccxt/host/exchange
 */

import type {
  EgressFetch,
  ExchangeAdapter,
  ExchangeCapabilitySettings,
  ExchangeCardsInput,
  ExchangeCredentialField,
  ExchangeProbeCapability,
  ExchangeProbeInput,
  ExchangeProbeResult,
  ExchangeSourceSettings,
  ExchangeSourceSpec,
  Venue,
} from 'dsh-invest';
import type { CcxtExchangeInfo } from './discovery.ts';
import { resolvedMarketTypes } from './discovery.ts';
import { ccxtVenue, loadCcxtExchange, type CcxtFetch, type CcxtLoader } from './venue.ts';

/** 能力目录 id;测试与适配器共用。 */
export const CCXT_CAPABILITIES = {
  spotData: 'spot-data',
  perpData: 'perp-data',
  spotAccount: 'spot-account',
  perpAccount: 'perp-account',
} as const;

/** 执行器可服务的模式。一个工厂只服务其中一个。 */
export type CcxtExecutorMode = 'live' | 'testnet';

/**
 * 账户执行器的 id。
 *
 * 同时带模式与规范市场身份：`live:ccxt:okx:spot` / `testnet:ccxt:okx:linear-usdt`。
 * M4 的工厂用同一个函数，保证账户卡指得到执行器。
 * @param exchange - ccxt 交易所 id。
 * @param marketType - `spot` / `linear-<settle>` / `inverse-<settle>` …
 * @param mode - live 或 testnet。
 * @returns 执行器 id。
 */
export function executorIdFor(exchange: string, marketType: string, mode: CcxtExecutorMode): string {
  return `${mode}:ccxt:${exchange}:${marketType}`;
}

/**
 * 一个交易所该注册哪些执行器模式。
 *
 * testnet 只在 ccxt 声明 `has.sandbox` 时出现：没有沙箱的交易所只注册 live，
 * 否则会在 `/executors` 里给出一个切不过去的模式。
 * @param info - 发现阶段读到的静态能力。
 * @returns 模式清单（stable：live 在前）。
 */
/** ccxt 的粗 marketType → 与 manifest 一致的规范 marketKey。 */
export function ccxtExecutorMarketKey(marketType: string): string {
  if (marketType === 'spot') return 'spot';
  const [margin, settle] = marketType.split('-');
  if (margin !== 'linear' && margin !== 'inverse') return marketType;
  const effective = settle !== undefined && settle !== '' && settle !== 'unknown'
    ? settle.toUpperCase()
    : margin === 'linear' ? 'USDT' : 'BTC';
  return `${margin}-${effective.toLowerCase()}`;
}

export function ccxtExecutorModes(info: CcxtExchangeInfo): readonly CcxtExecutorMode[] {
  return info.sandbox ? ['live', 'testnet'] : ['live'];
}

/**
 * 一个粗粒度能力（spot/perp）落到真实市场身份。
 *
 * M3 的能力目录与账户卡仍用核心的 spot/perp 两档；这里把卡片折到该交易所真实存在
 * 的某个市场身份上，执行器 id 才对得上。衍生品优先 linear（多数账户在 linear），
 * 没有 linear 才用剩下的第一个身份。
 * @param info - 交易所能力。
 * @param kind - 粗粒度能力。
 * @returns marketType；该交易所有没有这类市场时 undefined。
 */
function marketTypeOfKind(info: CcxtExchangeInfo, kind: 'spot' | 'perp'): string | undefined {
  if (kind === 'spot') return info.marketTypes.includes('spot') ? 'spot' : undefined;
  const derivatives = info.marketTypes.filter((marketType) => marketType !== 'spot');
  return derivatives.find((marketType) => marketType.startsWith('linear-')) ?? derivatives[0];
}

/** ccxt 的凭据字段 → 界面字段。 */
const CREDENTIAL_FIELDS: Readonly<Record<string, ExchangeCredentialField>> = {
  apiKey: { key: 'apiKey', label: 'API Key', required: true, secret: false },
  secret: { key: 'secret', label: 'API Secret', required: true, secret: true },
  password: { key: 'password', label: 'Passphrase', required: true, secret: true },
  uid: { key: 'uid', label: 'UID', required: true, secret: false },
  token: { key: 'token', label: 'Token', required: true, secret: true },
};

/**
 * 从发现到的 `requiredCredentials` 生成凭据字段。
 * @param info - 交易所能力。
 * @returns 界面字段(必填项来自 ccxt)。
 */
export function credentialFieldsOf(info: CcxtExchangeInfo): ExchangeCredentialField[] {
  return info.requiredCredentials
    .map((key) => CREDENTIAL_FIELDS[key] ?? { key, label: key, required: true, secret: true })
    .map((field) => ({ ...field }));
}

/** 能力目录:即使探针失败，界面也要能按它逐项显示。 */
const CAPABILITY_CATALOG = [
  { id: CCXT_CAPABILITIES.spotData, label: 'Spot market data', kind: 'data' as const, market: 'spot' },
  { id: CCXT_CAPABILITIES.perpData, label: 'Perp market data', kind: 'data' as const, market: 'perp' },
  { id: CCXT_CAPABILITIES.spotAccount, label: 'Spot account', kind: 'account' as const, market: 'spot' },
  { id: CCXT_CAPABILITIES.perpAccount, label: 'Perp account', kind: 'account' as const, market: 'perp' },
] as const;

/** `probe` 交给 `cards` 的元数据；只活在这一次连接流程里，不落盘。 */
interface CcxtProbeMeta {
  readonly spot: boolean;
  readonly perp: boolean;
}

/**
 * 核心的 `EgressFetch` → ccxt 的 fetch 形状。
 *
 * 适配器拿到的是**已经按连接/代理选好**的出站面；ccxt 只要 `ok/status/json/text`。
 * @param fetch - 核心出站面。
 * @returns ccxt fetch。
 */
export function ccxtFetchOf(fetch: EgressFetch): CcxtFetch {
  return async (url, init) => {
    const response = await fetch(url, init as {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      signal?: AbortSignal;
    });
    return {
      ok: response.ok,
      status: response.status,
      json: () => response.json(),
      text: () => response.text(),
      headers: {},
    };
  };
}

/** 只看非空的凭据。 */
function credentialConfig(credentials: Readonly<Record<string, string>>): Record<string, string> {
  const config: Record<string, string> = {};
  for (const [key, value] of Object.entries(credentials)) {
    if (typeof value === 'string' && value.trim() !== '') config[key] = value.trim();
  }
  return config;
}

/** 认证/权限类失败；其余归到「连不上」。 */
function isAuthError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /api.?key|signature|unauthori[sz]ed|authentication|permission|invalid key|forbidden|401|403/i.test(message);
}

/** 一个失败能力的简写。 */
function unavailable(
  id: string,
  message: string,
  state?: ExchangeCapabilitySettings['state'],
): ExchangeProbeCapability {
  return {
    id,
    available: false,
    ...(state === undefined ? {} : { state }),
    message,
  };
}

/**
 * 造一个 ccxt 交易所适配器。
 * @param info - 发现阶段读到的静态能力。
 * @param options - 加载器（测试注入）。
 * @returns `ExchangeAdapter`。
 */
export function createCcxtExchangeAdapter(
  info: CcxtExchangeInfo,
  options: { readonly load?: CcxtLoader } = {},
): ExchangeAdapter {
  const load = options.load ?? loadCcxtExchange;
  const label = info.id.charAt(0).toUpperCase() + info.id.slice(1);

  const modes = ccxtExecutorModes(info);
  return {
    id: info.id,
    label,
    modes,
    // 每个真实市场身份 × 每个模式一条；没有市场证据的交易所不列执行器。
    executorIds: resolvedMarketTypes(info.marketTypes).flatMap((marketType) => modes.map((mode) => executorIdFor(info.id, ccxtExecutorMarketKey(marketType), mode))),
    credentialFields: credentialFieldsOf(info),
    capabilities: CAPABILITY_CATALOG.map((capability) => ({ ...capability })),

    async probe(input: ExchangeProbeInput): Promise<ExchangeProbeResult> {
      const credentials = credentialConfig(input.credentials);
      let exchange;
      try {
        exchange = await load(info.id, ccxtFetchOf(input.fetch), {
          ...credentials,
          ...(input.mode === 'testnet' ? { sandbox: true } : {}),
        });
      } catch (error) {
        const message = `无法加载 ${info.id}:${error instanceof Error ? error.message : String(error)}`;
        return {
          capabilities: CAPABILITY_CATALOG.map((capability) => unavailable(capability.id, message)),
        };
      }

      if (input.mode === 'testnet' && typeof exchange.setSandboxMode === 'function') {
        try {
          exchange.setSandboxMode(true);
        } catch {
          // 有些交易所声明了 sandbox 但实现会抛;探针继续,按真实请求结果回答。
        }
      }

      let markets: readonly import('./venue.ts').CcxtMarket[] = [];
      try {
        if (exchange.markets === undefined && typeof exchange.loadMarkets === 'function') {
          await exchange.loadMarkets();
        }
        markets = Object.values(exchange.markets ?? {});
      } catch (error) {
        const message = `行情目录不可用:${error instanceof Error ? error.message : String(error)}`;
        return {
          capabilities: CAPABILITY_CATALOG.map((capability) => unavailable(
            capability.id,
            message,
            capability.kind === 'account' ? 'unreachable' : undefined,
          )),
        };
      }

      const spot = markets.some((market) => market.spot === true);
      const perp = markets.some((market) => market.contract === true || market.swap === true);
      const hasOHLCV = exchange.has?.['fetchOHLCV'] === true || exchange.has?.['fetchOHLCV'] === 'emulated';
      const capabilities: ExchangeProbeCapability[] = [];

      for (const market of ['spot', 'perp'] as const) {
        const present = market === 'spot' ? spot : perp;
        if (present && hasOHLCV) {
          capabilities.push({ id: `${market}-data`, available: true });
        } else {
          capabilities.push(unavailable(
            `${market}-data`,
            present ? '该交易所不支持 K 线接口' : `该交易所没有 ${market} 市场`,
          ));
        }
      }

      const withCredentials = Object.keys(credentials).length > 0;
      /*
       * 账户能力是交易所级的,只探一次。逐市场各调一次 fetchBalance 会把私有端点
       * 的配额翻倍,而且两边的失败原因本来就会一样。
       */
      type AccountAnswer = { readonly ok: true } | { readonly ok: false; readonly state: 'unauthorized' | 'unreachable'; readonly message: string };
      let account: AccountAnswer | undefined;
      if (withCredentials) {
        if (typeof exchange.fetchBalance !== 'function') {
          account = { ok: false, state: 'unauthorized', message: 'ccxt 未提供 fetchBalance' };
        } else {
          try {
            await exchange.fetchBalance();
            account = { ok: true };
          } catch (error) {
            account = {
              ok: false,
              state: isAuthError(error) ? 'unauthorized' : 'unreachable',
              message: error instanceof Error ? error.message : String(error),
            };
          }
        }
      }

      for (const market of ['spot', 'perp'] as const) {
        const present = market === 'spot' ? spot : perp;
        const id = `${market}-account`;
        if (!present) {
          capabilities.push(unavailable(id, `该交易所没有 ${market} 市场`));
        } else if (!withCredentials) {
          capabilities.push(unavailable(id, '需要 API Key', 'unauthorized'));
        } else if (account === undefined || !account.ok) {
          capabilities.push(unavailable(
            id,
            account?.message ?? '账户探针不可用',
            account?.state ?? 'unauthorized',
          ));
        } else {
          capabilities.push({ id, available: true, state: 'connected' });
        }
      }

      const meta: CcxtProbeMeta = { spot, perp };
      return { capabilities, meta };
    },

    cards(input: ExchangeCardsInput): {
      readonly accounts: readonly import('dsh-invest').ExchangeAccountSpec[];
      readonly sources: readonly ExchangeSourceSpec[];
    } {
      const meta = input.probeMeta as CcxtProbeMeta | undefined;
      const accounts: import('dsh-invest').ExchangeAccountSpec[] = [];
      const sources: ExchangeSourceSpec[] = [];
      for (const capability of input.capabilities) {
        if (!capability.available) continue;
        const market = capability.market === 'perp' ? 'perp' as const : 'spot' as const;
        if (meta !== undefined && (market === 'spot' ? !meta.spot : !meta.perp)) continue;
        const marketType = marketTypeOfKind(info, market);
        if (marketType === undefined) continue;
        const suffix = market === 'spot' ? 'Spot' : 'Perp';
        if (capability.kind === 'account') {
          accounts.push({
            market,
            label: `${input.label} · ${suffix}`,
            executorId: executorIdFor(info.id, ccxtExecutorMarketKey(marketType), input.mode),
            state: 'connected',
          });
        } else if (capability.kind === 'data') {
          sources.push({
            market,
            label: `${input.label} · ${suffix}`,
            baseUrl: info.apiUrl,
          });
        }
      }
      return { accounts, sources };
    },

    venue(source: ExchangeSourceSettings): Venue | undefined {
      const marketType = marketTypeOfKind(info, source.market === 'perp' ? 'perp' : 'spot');
      if (marketType === undefined) return undefined;
      // 派生源的 id 是 `okx_spot_<connection>`;ccxt 交易所 id 仍是 `okx`。
      return ccxtVenue({
        id: source.id,
        exchange: info.id,
        provider: info.id,
        market: marketType,
      });
    },
  };
}
