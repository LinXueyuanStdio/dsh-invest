import type { Chain, Company, Listing, Product } from './chains.ts';

export interface Match {
  node: Product;
  term: string;
  kind: 'products' | 'name';
}
export interface Candidate {
  symbol: string;
  listing: Listing;
  matches: Match[];
  index?: string;
  date?: string;
  stale?: boolean;
}
export interface Universe {
  chain: string;
  listings: Record<string, Listing>;
  found?: Candidate[];
  revision?: number;
  truncated?: boolean;
}
export interface Basket {
  chain: string;
  found: Candidate[];
  missing: string[];
}
export function candidateFirm(c: Candidate, match?: Match): Company {
  const name = c.listing.name || c.symbol;
  return { symbol: c.symbol, name: { zh: name, en: name }, listing: c.listing, match };
}
export function attach(chain: Chain, found: Candidate[]): Chain {
  // 只有发布方的产品字段命中才进入环节样本。名称、行业和指数命中保留在发现列表。
  const byNode = new Map<string, Company[]>();
  for (const c of found)
    for (const m of c.matches) {
      if (c.stale || m.kind !== 'products') continue;
      const a = byNode.get(m.node) ?? [];
      a.push(candidateFirm(c, m));
      byNode.set(m.node, a);
    }
  return {
    ...chain,
    nodes: chain.nodes.map((n) => {
      const existing = new Set(n.firms.map((f) => f.symbol));
      return { ...n, firms: [...n.firms, ...(byNode.get(n.id) ?? []).filter((f) => !existing.has(f.symbol))] };
    }),
  };
}
export function combine(...groups: (Candidate[] | undefined)[]) {
  const map = new Map<string, Candidate>();
  for (const group of groups)
    for (const c of group ?? []) {
      const prev = map.get(c.symbol);
      map.set(
        c.symbol,
        prev
          ? {
              ...c,
              ...prev,
              index: [...new Set([prev.index, c.index].filter(Boolean))].join(' · ') || undefined,
              date: c.date ?? prev.date,
              stale: prev.stale,
            }
          : c,
      );
    }
  return [...map.values()];
}

export interface Evidence {
  chain: string;
  venue: string;
  ticker: string;
  lines: string[];
  filings: { title: string; source: string; publishedAt: number; url?: string }[];
  matches: Match[];
  stale: boolean;
}
