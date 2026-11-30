/**
 * 从 venue manifest 推导 catalog slot。
 *
 * slot 是 `venue × market`；节奏、保留、字段需求都从 manifest 的资产类别、
 * 市场时钟与目录能力推导，不在 provider 里重复声明。
 *
 * @module dsh-invest/host/catalog/slots
 */

import type { MarketKey } from '../../shared/invest/identity.ts';
import { marketKey } from '../../shared/invest/identity.ts';
import type {
  CatalogCadence,
  CatalogField,
  CatalogMergePolicy,
  CatalogSlotDecl,
  CatalogRetention,
} from '../../shared/invest/catalog.ts';
import { CATALOG_DEFAULT_LIMITS, catalogSlotId } from '../../shared/invest/catalog.ts';
import type { VenueManifest } from '../../shared/invest/manifest.ts';

/** 推导参数。 */
export interface DeriveSlotOptions {
  /** manifest 是否有湖切面；有则默认 overlay。 */
  readonly hasLake?: boolean;
  /** 所有目录源都不联网（静态种子）。 */
  readonly staticSources?: boolean;
}

const HOUR = 60 * 60 * 1_000;
const DAY = 24 * HOUR;

/** 连续市场的节奏。 */
function intervalCadence(softTtlMs: number): CatalogCadence {
  return { kind: 'interval', softTtlMs };
}

/** 默认保留：soft 的 4 倍，最多 7 天。 */
function retentionOf(softTtlMs: number): CatalogRetention {
  return {
    softTtlMs,
    hardTtlMs: Math.min(7 * DAY, Math.max(softTtlMs * 4, 48 * HOUR)),
    keepGenerations: 3,
  };
}

/** 一个市场的日更节奏；没有时钟时返回 undefined。 */
function dailyCadenceOf(
  manifest: VenueManifest,
  market: MarketKey,
): CatalogCadence | undefined {
  const decl = manifest.markets.find((one) => {
    try {
      return marketKey(one.family, one.contract) === market;
    } catch {
      return false;
    }
  });
  const clock = decl?.clock;
  if (clock === undefined || clock.sessions.length === 0) return undefined;
  const close = clock.sessions[clock.sessions.length - 1]!.close;
  return { kind: 'daily', close, delayMs: 15 * 60_000, timezone: clock.timezone };
}

/**
 * 默认字段需求。
 * @param manifest - venue manifest。
 * @returns `ticker/assetClass`，声明了 names 时加 `name`。
 */
export function defaultNeedsOf(manifest: VenueManifest): readonly CatalogField[] {
  const needs: CatalogField[] = ['ticker', 'assetClass'];
  if (manifest.facets.catalog?.caps.names === true) needs.push('name');
  return needs;
}

/**
 * 一个 manifest 的全部 catalog slot。
 * @param manifest - venue manifest。
 * @param marketKeys - 已校验的 market keys。
 * @param options - 湖/静态源提示。
 * @returns 顺序与 marketKeys 一致。
 */
export function deriveCatalogSlots(
  manifest: VenueManifest,
  marketKeys: readonly MarketKey[],
  options: DeriveSlotOptions = {},
): readonly CatalogSlotDecl[] {
  const catalog = manifest.facets.catalog;
  if (catalog === undefined) return [];
  const capsMarkets = catalog.caps.markets;
  const needs = defaultNeedsOf(manifest);
  const venue = manifest.id;
  const out: CatalogSlotDecl[] = [];

  for (const market of marketKeys) {
    if (capsMarkets !== undefined && !capsMarkets.includes(market)) continue;
    const decl = manifest.markets.find((one) => {
      try {
        return marketKey(one.family, one.contract) === market;
      } catch {
        return false;
      }
    });
    if (decl === undefined) continue;

    const cadence = cadenceFor(manifest, market, options);
    const retention = cadence.kind === 'static'
      ? { ...retentionOf(DAY), keepGenerations: 3 }
      : cadence.kind === 'daily'
        ? retentionOf(DAY)
        : cadence.kind === 'interval'
          ? retentionOf(cadence.softTtlMs)
          : retentionOf(DAY);
    out.push({
      id: catalogSlotId(venue, market),
      venue,
      market,
      title: {
        zh: `${manifest.display.zh} · ${decl.display.zh}`,
        en: `${manifest.display.en} · ${decl.display.en}`,
      },
      version: 1,
      needs,
      cadence,
      retention,
      merge: mergeOf(venue, market, options.hasLake === true),
      limits: manifest.assetClass === 'prediction'
        ? { ...CATALOG_DEFAULT_LIMITS, allowEmpty: true, minRows: 0 }
        : CATALOG_DEFAULT_LIMITS,
    });
  }
  return out;
}

/** 节奏推导。 */
function cadenceFor(
  manifest: VenueManifest,
  market: MarketKey,
  options: DeriveSlotOptions,
): CatalogCadence {
  if (options.staticSources === true) return { kind: 'static' };
  if (manifest.assetClass === 'crypto') return intervalCadence(6 * HOUR);
  if (manifest.assetClass === 'prediction') return intervalCadence(HOUR);
  if (
    manifest.assetClass === 'equity'
    || manifest.assetClass === 'etf'
    || manifest.assetClass === 'fund'
  ) {
    return dailyCadenceOf(manifest, market) ?? intervalCadence(DAY);
  }
  return intervalCadence(DAY);
}

/** 合并策略。 */
function mergeOf(
  venue: string,
  market: string,
  hasLake: boolean,
): CatalogMergePolicy {
  if (!hasLake) return { mode: 'single' };
  return {
    mode: 'overlay',
    fieldOrder: {
      status: [`lake:${venue}:${market}`],
      mintick: [`lake:${venue}:${market}`],
      name: [`provider:${venue}:${market}`],
      description: [`provider:${venue}:${market}`],
    },
    allowAdd: false,
  };
}
