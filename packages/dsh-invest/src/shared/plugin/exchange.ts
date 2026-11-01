/**
 * 交易所面：一把 Key → 能力 → 账户卡 / 数据源卡。
 *
 * `ExchangeDescriptor` 是纯目录（wire 直接用），`ExchangeBehavior` 才是
 * `probe` / `cards` / `source` 三个动作。旧 `ExchangeAdapter` 把两者混在一起，
 * 于是每一层都要手写一个投影把函数剥掉。
 *
 * @module dsh-invest/shared/plugin/exchange
 */

import type { ConnectionId, ExecutorId, VenueId } from '../ids.ts';
import type { EpochMs } from '../market/time.ts';
import type { Result } from '../market/result.ts';
import type { AccountState } from '../trading/index.ts';
import type { LocalizedText } from '../locale.ts';
import type { Identified, Featured, Owned, Presentable } from './atom.ts';
import type { CapabilityProbe, CapabilityRef } from './capability.ts';
import type { CredentialField, Credentials } from './credential.ts';
import type { ConnectionMode, MarketType } from './kinds.ts';
import type { DataPorts, ProxyConfig } from './ports.ts';
import type { SourceContribution } from './source.ts';

/** 交易所目录。 */
export interface ExchangeDescriptor
  extends Identified<'exchange'>, Owned, Presentable, Featured {
  readonly modes: readonly ConnectionMode[];
  readonly executors: readonly ExecutorId[];
  readonly credentials: readonly CredentialField[];
  readonly capabilities: readonly CapabilityRef[];
}

/** 一次探针的输入。 */
export interface ProbeInput {
  readonly mode: ConnectionMode;
  readonly credentials: Credentials;
  readonly ports: DataPorts;
  readonly proxy: ProxyConfig;
  readonly now: () => EpochMs;
}

/** 一次探针的结果。 */
export interface ProbeReport {
  readonly capabilities: readonly CapabilityProbe[];
  /** 只交给同一个适配器的 `cards()`，不落盘。 */
  readonly meta?: unknown;
}

/** 一张派生账户卡。 */
export interface AccountCard {
  readonly marketType: MarketType;
  /** 可选覆盖文案；缺省由核心用「连接名 · 市场名」拼。 */
  readonly label?: LocalizedText;
  readonly executorId: ExecutorId;
  readonly state?: AccountState;
}

/** 一张派生数据源卡。 */
export interface SourceCard {
  readonly marketType: MarketType;
  /** 可选覆盖文案；缺省由核心用「连接名 · 市场名」拼。 */
  readonly label?: LocalizedText;
  readonly baseUrl: string;
}

/** `cards()` 的输入。 */
export interface CardsInput {
  readonly connectionId: ConnectionId;
  readonly label: string;
  readonly mode: ConnectionMode;
  readonly probes: readonly CapabilityProbe[];
  readonly meta?: unknown;
}

/** 派生卡片集合。 */
export interface ExchangeCards {
  readonly accounts: readonly AccountCard[];
  readonly sources: readonly SourceCard[];
}

/** 把一条派生数据源变成取数贡献所需的输入。 */
export interface SourceInstance {
  readonly id: VenueId;
  readonly connectionId: ConnectionId;
  readonly marketType: MarketType;
  readonly baseUrl: string;
}

/** 交易所行为。 */
export interface ExchangeBehavior {
  readonly probe: (input: ProbeInput) => Promise<Result<ProbeReport>>;
  readonly cards: (input: CardsInput) => Result<ExchangeCards>;
  readonly source: (instance: SourceInstance) => Result<SourceContribution | undefined>;
}

/** 一次注册的交易所贡献。 */
export interface ExchangeContribution {
  readonly descriptor: ExchangeDescriptor;
  readonly behavior: ExchangeBehavior;
}
