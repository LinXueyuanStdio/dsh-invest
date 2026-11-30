/**
 * 把 venue manifest 的 catalog / lake 切面注册成 CatalogSource。
 *
 * provider 只提供 `list(market, port)` 或湖名录；这里负责身份、ticker 解码、
 * 状态归一与 source id。核心不解析任何交易所字段。
 *
 * @module dsh-invest/host/catalog/sources
 */

import type { MarketKey } from '../../shared/invest/identity.ts';
import type {
  CatalogField,
  CatalogRow,
  CatalogSource,
  CatalogSlotDecl,
  CatalogInstrumentStatus,
} from '../../shared/invest/catalog.ts';
import { splitCatalogSymbol } from '../../shared/invest/catalog.ts';
import type { LakeMap, SymbolRow, VenueManifest } from '../../shared/invest/manifest.ts';
import type { VenueSymbol } from '../feed/index.ts';
import { deriveCatalogSlots } from './slots.ts';

/** 一次 venue 注册。 */
export interface CatalogVenueRegistration {
  readonly manifest: VenueManifest;
  readonly marketKeys: readonly MarketKey[];
}

/** 湖名录读取面；与 HostFeed 的 lakeIndex 同形。 */
export interface CatalogLakeIndex {
  (key: { readonly venue: string; readonly marketType: string }): Promise<
    readonly {
      readonly symbol: string;
      readonly marketType: string;
      readonly status?: string;
      readonly name?: string;
      readonly tickSize?: number;
    }[] | undefined
  >;
}

/** 注册表。 */
export interface CatalogSourceRegistry {
  register(registration: CatalogVenueRegistration): () => void;
  slots(): readonly CatalogSlotDecl[];
  slot(id: string): CatalogSlotDecl | undefined;
  slotFor(venue: string, market?: string): CatalogSlotDecl | undefined;
  sources(slot: string): readonly CatalogSource[];
  all(): readonly CatalogSource[];
  dispose(): void;
}

/** 构造参数。 */
export interface CatalogSourceRegistryOptions {
  readonly lakeIndex?: CatalogLakeIndex;
  readonly warn?: (message: string) => void;
}

/** 分块，避免把整表一次性交给 Store。 */
async function* chunked(rows: readonly CatalogRow[], size = 512): AsyncIterable<readonly CatalogRow[]> {
  for (let at = 0; at < rows.length; at += size) {
    yield rows.slice(at, at + size);
  }
}

/** manifest 的资产类别。 */
function assetClassOf(manifest: VenueManifest): CatalogRow['assetClass'] {
  if (manifest.assetClass !== undefined) return manifest.assetClass;
  switch (manifest.marketType) {
    case 'stock': return 'equity';
    case 'fx': return 'fx';
    case 'option': return 'option';
    case 'future': return 'future';
    case 'perp': return 'crypto';
    case 'spot': return 'crypto';
    default: return 'crypto';
  }
}

/** 上游状态词 → 领域状态。 */
export function catalogStatusOf(raw: string | undefined): CatalogInstrumentStatus {
  const value = raw?.trim().toUpperCase() ?? '';
  if (value === 'TRADING' || value === 'ACTIVE' || value === 'OPEN') return 'trading';
  if (value === 'HALTED' || value === 'SUSPENDED' || value === 'BREAK') return 'halted';
  if (value === 'DELISTED' || value === 'CLOSED' || value === 'INACTIVE') return 'delisted';
  return 'unknown';
}

/** 解码湖里的 symbol；坏编码原样返回。 */
function decodeLakeTicker(symbol: string): string {
  try {
    return decodeURIComponent(symbol);
  } catch {
    return symbol;
  }
}

/**
 * 一行 `SymbolRow` → `CatalogRow`。
 * @param symbol - provider 给的行。
 * @param market - 规范 marketKey。
 * @param manifest - 来源 manifest。
 * @returns 标准化行。
 */
export function catalogRowOf(
  symbol: SymbolRow,
  market: string,
  manifest: VenueManifest,
): CatalogRow {
  const ticker = symbol.ticker.trim();
  const assetClass = assetClassOf(manifest);
  const parts = splitCatalogSymbol(ticker, symbol.description, symbol.type ?? assetClass);
  return {
    ticker,
    market,
    ...(symbol.description === undefined ? {} : { name: symbol.description }),
    ...(symbol.description === undefined ? {} : { description: symbol.description }),
    base: parts.base,
    quote: parts.quote,
    assetClass,
    ...(symbol.type === undefined ? {} : { type: symbol.type }),
    ...(symbol.status === undefined ? {} : { status: catalogStatusOf(symbol.status) }),
    ...(symbol.mintick === undefined ? {} : { mintick: symbol.mintick }),
    ...(symbol.price === undefined ? {} : { price: symbol.price }),
    ...(symbol.eventId === undefined ? {} : { eventId: symbol.eventId }),
    ...(symbol.eventTitle === undefined ? {} : { eventTitle: symbol.eventTitle }),
    ...(symbol.outcomeIndex === undefined ? {} : { outcomeIndex: symbol.outcomeIndex }),
  };
}

/** 一个 manifest 的湖映射。 */
function lakeMapOf(manifest: VenueManifest, market: MarketKey): LakeMap | undefined {
  const lake = manifest.facets.lake;
  if (lake === undefined) return undefined;
  return lake.maps?.[market] ?? lake.map;
}

/** provider 目录源。 */
function providerSource(
  manifest: VenueManifest,
  slot: CatalogSlotDecl,
  provides: readonly CatalogField[],
): CatalogSource {
  const facet = manifest.facets.catalog;
  if (facet === undefined) throw new Error('providerSource 需要 catalog 切面');
  return {
    id: `provider:${slot.venue}:${slot.market}`,
    slot: slot.id,
    provides,
    cost: facet.caps.static === true ? 'local' : 'network',
    priority: manifest.order ?? 1000,
    async read(ctx) {
      const rows = (await facet.list(slot.market as MarketKey, ctx.port))
        .map((row) => catalogRowOf(row, slot.market, manifest));
      return { asOf: ctx.now, rows: chunked(rows) };
    },
  };
}

/** 湖名录源。 */
function lakeSource(
  manifest: VenueManifest,
  slot: CatalogSlotDecl,
  lakeIndex: CatalogLakeIndex,
  map: LakeMap,
  assetClass: CatalogRow['assetClass'],
): CatalogSource {
  return {
    id: `lake:${slot.venue}:${slot.market}`,
    slot: slot.id,
    provides: ['ticker', 'assetClass', 'status', 'mintick'],
    cost: 'local',
    priority: (manifest.order ?? 1000) + 10,
    async read(ctx) {
      const rows = await lakeIndex({ venue: map.venue, marketType: map.marketType });
      if (rows === undefined || rows.length === 0) throw new Error('湖名录为空');
      const mapped: CatalogRow[] = rows.map((row) => {
        const ticker = decodeLakeTicker(row.symbol);
        const parts = splitCatalogSymbol(ticker, row.name, assetClass);
        return {
          ticker,
          market: slot.market,
          ...(row.name === undefined ? {} : { name: row.name }),
          base: parts.base,
          quote: parts.quote,
          assetClass,
          status: catalogStatusOf(row.status),
          ...(row.tickSize === undefined ? {} : { mintick: row.tickSize }),
        };
      });
      return { asOf: ctx.now, rows: chunked(mapped) };
    },
  };
}

/**
 * 造一个 source 注册表。
 * @param options - 湖名录读取面与诊断。
 * @returns 注册表。
 */
export function createCatalogSourceRegistry(
  options: CatalogSourceRegistryOptions = {},
): CatalogSourceRegistry {
  const warn = options.warn ?? (() => { /* 静默 */ });
  const slots = new Map<string, CatalogSlotDecl>();
  const bySlot = new Map<string, CatalogSource[]>();
  const registrations = new Map<string, { sources: Set<string>; slots: Set<string> }>();

  const removeVenue = (venue: string): void => {
    const record = registrations.get(venue);
    if (record === undefined) return;
    for (const slot of record.slots) {
      slots.delete(slot);
      bySlot.delete(slot);
    }
    registrations.delete(venue);
  };

  return {
    register(registration) {
      const { manifest } = registration;
      removeVenue(manifest.id);
      const catalog = manifest.facets.catalog;
      if (catalog === undefined) return () => { /* 没有目录切面 */ };

      const provides: readonly CatalogField[] = catalog.caps.provides
        ?? (catalog.caps.names === true
          ? ['ticker', 'assetClass', 'name', 'description']
          : ['ticker', 'assetClass']);
      const derived = deriveCatalogSlots(manifest, registration.marketKeys, {
        hasLake: manifest.facets.lake !== undefined,
        staticSources: catalog.caps.static === true,
      });
      if (derived.length === 0) {
        warn(`[catalog] ${manifest.id} 没有可注册的目录 slot`);
        return () => { /* 空注册 */ };
      }
      const record = { sources: new Set<string>(), slots: new Set<string>() };
      for (const slot of derived) {
        slots.set(slot.id, slot);
        record.slots.add(slot.id);
        const sources: CatalogSource[] = [providerSource(manifest, slot, provides)];
        const map = lakeMapOf(manifest, slot.market as MarketKey);
        if (map !== undefined && options.lakeIndex !== undefined) {
          sources.push(lakeSource(manifest, slot, options.lakeIndex, map, assetClassOf(manifest)));
        }
        bySlot.set(slot.id, sources);
        for (const source of sources) record.sources.add(source.id);
      }
      registrations.set(manifest.id, record);
      return () => {
        if (registrations.get(manifest.id) !== record) return;
        removeVenue(manifest.id);
      };
    },

    slots: () => [...slots.values()],
    slot: (id) => slots.get(id),
    slotFor(venue, market) {
      const matches = [...slots.values()].filter((slot) =>
        slot.venue === venue && (market === undefined || slot.market === market));
      return matches.length === 1 ? matches[0] : undefined;
    },
    sources: (slot) => bySlot.get(slot) ?? [],
    all: () => [...bySlot.values()].flat(),
    dispose() {
      slots.clear();
      bySlot.clear();
      registrations.clear();
    },
  };
}

/** 核心内部用的 venue symbol 映射（`/data/:venue/symbols` 走它）。 */
export function venueSymbolsOf(rows: readonly CatalogRow[]): VenueSymbol[] {
  return rows.map((row) => ({
    ticker: row.ticker,
    market: row.market,
    ...(row.name === undefined ? {} : { description: row.name }),
    ...(row.type === undefined ? {} : { type: row.type }),
    ...(row.status === undefined ? {} : { status: row.status }),
    ...(row.mintick === undefined ? {} : { mintick: row.mintick }),
  }));
}
