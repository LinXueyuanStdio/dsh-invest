/**
 * 私有流 kind：`balance` / `orders` / `positions` / `myTrades`。
 *
 * 与公开行情 kind 的差别只有一处身份轴：`credentialRef` 进 key。它是**不透明
 * 引用**（连接 id），不是密钥；宿主在这里按工作区校验归属，Provider 再按它读
 * 凭据商店。没有授权回调时一律拒绝（fail closed）。
 *
 * @module dsh-invest/host/mux/kinds/private
 */

import { contractIdentity, contractOf } from '../../../shared/invest/contract.ts';
import {
  MARKET_FAMILIES,
  type ContractSpec,
  type MarketFamily,
} from '../../../shared/invest/identity.ts';
import type { StreamChannel, StreamRequest, StreamSpec } from '../../../shared/invest/stream.ts';
import type { KindId, KindInfo } from '../../../shared/mux/wire.ts';
import type { InvestHub } from '../../invest/hub/index.ts';
import type { MuxPlanner } from '../broker.ts';
import type { MuxSink } from '../server.ts';

/** 本文件负责的四个 kind。 */
export const PRIVATE_KIND_IDS = ['balance', 'orders', 'positions', 'myTrades'] as const;
export type PrivateKindId = (typeof PRIVATE_KIND_IDS)[number];

/** 目录项。 */
/**
 * 私有行情 kind（账户余额 / 订单 / 持仓 / 我的成交）。
 *
 * ⚠️ **目前没有浏览器消费者**：资产页读的是一元的 `GET /asset`（一次组合读），
 * 不走订阅面。这四个 kind 是给「资产页实时化」预留的宿主能力，订阅路径与鉴权
 * （`authorizeCredential`，fail closed）都已实现并有单测。
 * `next.html` 的 W0–W6 不包含它们，所以界面上看不到它们在工作 —— 这是**已知的预留**，
 * 不是遗漏；接界面时只要给资产页加一条 `private` 端口的订阅即可。
 */
export const PRIVATE_KIND_INFOS: readonly KindInfo[] = [
  { id: 'balance', title: { zh: '账户余额', en: 'Balance' }, key: 'structured', delivery: 'latest', version: 1 },
  { id: 'orders', title: { zh: '订单', en: 'Orders' }, key: 'structured', delivery: 'journal', version: 1 },
  { id: 'positions', title: { zh: '持仓', en: 'Positions' }, key: 'structured', delivery: 'journal', version: 1 },
  { id: 'myTrades', title: { zh: '我的成交', en: 'My trades' }, key: 'structured', delivery: 'journal', version: 1 },
];

/** 归一后的私有 key。 */
export interface PrivateKey {
  readonly venue: string;
  readonly credentialRef: string;
  readonly symbol: string;
  readonly family: MarketFamily;
  readonly contract?: ContractSpec;
  readonly session?: 'regular' | 'extended';
}

/** 构造参数。 */
export interface PrivatePlannerOptions {
  readonly hub: InvestHub;
  readonly workspaceOf?: (sessionId?: string) => Promise<string | undefined> | string | undefined;
  /**
   * 凭据归属校验；缺席时所有私有订阅都拒绝（fail closed）。
   */
  readonly authorizeCredential?: (
    workspace: string | undefined,
    credentialRef: string,
    kind: PrivateKindId,
  ) => Promise<boolean> | boolean;
}

function badArgs(message: string): never {
  throw Object.assign(new Error(message), { code: 'bad-args' });
}

function forbidden(message: string): never {
  throw Object.assign(new Error(message), { code: 'forbidden' });
}

function text(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') badArgs(`${name} 必须是非空字符串`);
  return value.trim();
}

/**
 * 归一并私有 key。
 * @param raw - 客户端给的原始值。
 * @returns 规整后的 key。
 */
export function normalizePrivateKey(raw: unknown): PrivateKey {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) badArgs('key 必须是对象');
  const row = raw as Record<string, unknown>;
  const venue = text(row['venue'], 'venue');
  const credentialRef = text(row['credential'], 'credential');
  const familyValue = row['family'];
  const family: MarketFamily = familyValue === undefined
    ? 'spot'
    : (MARKET_FAMILIES as readonly unknown[]).includes(familyValue)
      ? familyValue as MarketFamily
      : badArgs(`family 只能是 ${MARKET_FAMILIES.join(' / ')}`);
  const contract = contractOf(row['contract'], family);
  if (contract === null) badArgs('contract 需要 margin/settle，可选 expiry/strike/right');
  const symbolValue = row['symbol'];
  const symbol = symbolValue === undefined ? '*' : text(symbolValue, 'symbol');
  const sessionValue = row['session'];
  if (sessionValue !== undefined && sessionValue !== 'regular' && sessionValue !== 'extended') {
    badArgs('session 只能是 regular 或 extended');
  }
  return {
    venue,
    credentialRef,
    symbol,
    family,
    ...(contract === undefined ? {} : { contract }),
    ...(sessionValue === undefined ? {} : { session: sessionValue as 'regular' | 'extended' }),
  };
}

/** 一条私有订阅的身份。 */
export function privateIdentity(
  kind: PrivateKindId,
  key: PrivateKey,
  workspace: string | undefined,
): string {
  return [
    'private', kind, workspace ?? '', key.venue, key.credentialRef, key.symbol,
    key.family, contractIdentity(key.contract), key.session ?? '',
  ].join('\u0000');
}

/**
 * 造四个私有 kind 的规划器。
 * @param options - Hub、工作区与授权。
 * @returns kind → 规划器。
 */
export function createPrivatePlanners(options: PrivatePlannerOptions): ReadonlyMap<PrivateKindId, MuxPlanner> {
  const planners = new Map<PrivateKindId, MuxPlanner>();
  for (const kind of PRIVATE_KIND_IDS) {
    planners.set(kind, async (request) => {
      const key = normalizePrivateKey(request.key);
      let workspace: string | undefined;
      try {
        workspace = await options.workspaceOf?.(request.sessionId);
      } catch {
        workspace = undefined;
      }
      if (options.authorizeCredential === undefined) forbidden('这个部署没有开放私有流');
      let allowed = false;
      try {
        allowed = await options.authorizeCredential!(workspace, key.credentialRef, kind);
      } catch {
        allowed = false;
      }
      if (!allowed) forbidden('无权订阅这个凭据的私有流');
      return {
        identity: privateIdentity(kind, key, workspace),
        open: (sink) => openPrivate(kind, key, workspace, options.hub, sink),
      };
    });
  }
  return planners;
}

/** 真正向 Hub 订阅。 */
async function openPrivate(
  kind: PrivateKindId,
  key: PrivateKey,
  workspace: string | undefined,
  hub: InvestHub,
  sink: MuxSink,
): Promise<{ stop: () => void; mode: 'stream' }> {
  const request: StreamRequest = {
    ...(workspace === undefined ? {} : { workspace }),
    series: {
      venue: key.venue,
      family: key.family,
      symbol: key.symbol,
      timeframe: '1m' as StreamSpec['series']['timeframe'],
      ...(key.contract === undefined ? {} : { contract: key.contract }),
    },
    channel: kind as StreamChannel,
    credentialRef: key.credentialRef,
    ...(key.session === undefined ? {} : { session: key.session }),
  };
  // 订单/持仓/我的成交是事件流，不能用 latest 的「只留最后一帧」。
  const topic = kind === 'balance'
    ? undefined
    : { delivery: 'journal' as const, maxQueue: 64, overflow: 'reset' as const };
  const subscription = await hub.subscribe(key.venue, request, {
    push: (payload) => sink.push(payload),
    status: (state) => sink.status(state),
    error: (failure) => sink.error(failure.code, failure.message),
  }, topic);
  return { stop: () => { subscription.stop(); }, mode: 'stream' };
}
