import { chipSections } from './chips.ts';
import type { CatalogProfile } from 'dsh-invest';
import type { Match } from './discovery.ts';
import { processes } from './processes.ts';
import { aliases } from './aliases.ts';

export type Language = 'zh' | 'en';
export type Text = Record<Language, string>;
export type Material = 'lc' | 'cu' | 'al' | 'ag' | 'ps' | 'si';
export type Product = Model | `chip-${string}`;
export type Model = (typeof processes)[number]['columns'][number][number]['id'];
export interface Listing extends CatalogProfile {
  venue: string;
  ticker: string;
  market: string;
  name?: string;
  status?: string;
}
export interface Company {
  symbol: string;
  name: Text;
  listing?: Listing;
  alias?: string;
  match?: Match;
}
export interface Station {
  id: Product;
  name: Text;
  note: Text;
  x: number;
  y: number;
  inputs: readonly Product[];
  firms: Company[];
  commodity?: Material;
  model: Model;
  terms?: string;
}
export interface Chain {
  parent?: string;
  id: string;
  name: Text;
  focus: Product;
  nodes: Station[];
}
export interface Focus {
  chain: string;
  node: Product;
}
export const text = (zh: string, en: string): Text => ({ zh, en });
export const domestic = (s: string) => /^(sh|sz|bj)\d{6}$/.test(s);
export const codeOf = (s: string) => (domestic(s) ? s.slice(2) : s);
export const marketNames = {
  cn: text('A 股', 'CN'),
  hk: text('港股', 'HK'),
  us: text('美股', 'US'),
  jp: text('日本', 'JP'),
  kr: text('韩国', 'KR'),
  tw: text('台湾', 'TW'),
  in: text('印度', 'IN'),
  eu: text('欧元区', 'EUR'),
};
export function regionOf(symbol: string): keyof typeof marketNames {
  if (domestic(symbol)) return 'cn';
  const suffix = symbol.split('.')[1];
  if (!suffix) return 'us';
  if (suffix === 'T') return 'jp';
  if (suffix === 'KS' || suffix === 'KQ' || suffix === 'KONEX') return 'kr';
  if (suffix === 'TW' || suffix === 'TWO') return 'tw';
  if (suffix === 'NS') return 'in';
  if (suffix === 'HK') return 'hk';
  return 'eu';
}
export const chains: Chain[] = processes.map(({ id, name, focus, columns }) => ({
  id,
  name,
  focus,
  nodes: columns.flatMap((column, x) =>
    column.map(({ symbols, ...stage }, y) => ({
      ...stage,
      model: stage.id,
      x,
      y: y + (3 - column.length) * 0.5,
      firms: symbols.map((symbol) => ({ symbol, name: aliases[symbol] })),
    })),
  ),
}));
export const maps = [...chains, ...chipSections];
export const battery = chains[0]!;
export const companies = (chain: Chain) =>
  Array.from(new Map(chain.nodes.flatMap((n) => n.firms.map((f) => [f.symbol, f] as const))).values());
export function adjacent(chain: Chain, n: Station) {
  return chain.nodes.filter((other) => n.inputs.includes(other.id) || other.inputs.includes(n.id));
}
export function enrich(chain: Chain, entries: Record<string, Listing> | undefined): Chain {
  if (!entries) return chain;
  return {
    ...chain,
    nodes: chain.nodes.map((n) => ({
      ...n,
      firms: n.firms.map((f) => {
        const listing = entries[f.symbol];
        if (!listing) return f;
        const native = listing.name?.trim();
        const name =
          native && ['cn', 'hk', 'tw'].includes(regionOf(f.symbol)) && /[一-龥]/.test(native)
            ? text(native, f.name.en)
            : f.name;
        return { ...f, listing, name, alias: f.name.zh };
      }),
    })),
  };
}

// Traverse each direction independently. Following a sibling's inputs after a downstream hop
// would incorrectly colour every branch entering the same factory as an upstream supplier.
export function paths(chain: Chain, active: Product) {
  const upstream = new Set<Product>(),
    downstream = new Set<Product>();
  for (const node of chain.nodes.slice().reverse()) {
    if (node.id === active || upstream.has(node.id)) for (const id of node.inputs) upstream.add(id);
  }
  for (const node of chain.nodes) {
    if (node.inputs.some((input) => input === active || downstream.has(input))) downstream.add(node.id);
  }
  return { upstream, downstream };
}
