import { useState } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { type Chain, type Language, type Company, type Station, regionOf } from '../shared/chains.ts';
import { aliases } from '../shared/aliases.ts';
import { useFeed } from './data.ts';
import { Source } from './details.tsx';

// 逐笔有出处的公司关系与工序依赖分开。这里不向目录添加任何标的。
const filing = 'https://www.sec.gov/Archives/edgar/data/1045810/000104581026000021/nvda-20260125.htm';
const disclosed = [
  ['2330.TW', '晶圆代工', 'Foundry'],
  ['005930.KS', '晶圆代工', 'Foundry'],
  ['000660.KS', '存储器', 'Memory'],
  ['005930.KS', '存储器', 'Memory'],
  ['MU', '存储器', 'Memory'],
  ['2317.TW', '委托制造', 'Contract manufacturing'],
] as const;
export function Relations({
  firm,
  chain,
  locale,
  data,
  jump,
  open,
}: {
  firm: Company;
  chain: Chain;
  locale: Language;
  data: InvestDataApi;
  jump: (n: Station, f: Company) => void;
  open: (f: Company) => void;
}) {
  const zh = locale === 'zh',
    us = regionOf(firm.symbol) === 'us';
  const [query, start] = useState(false);
  const feed = useFeed(data, 'chain:relationships', query && us ? { ticker: firm.symbol } : null);
  const rows = disclosed.filter(([symbol]) => symbol === firm.symbol || firm.symbol === 'NVDA');
  const go = (symbol: string, name: string, role?: string) => {
    const stages = chain.nodes.filter((n) => n.firms.some((f) => f.symbol === symbol));
    const n =
      stages.find((n) =>
        role === 'Memory'
          ? ['memory', 'chip-hbm', 'chip-dram'].includes(n.id)
          : role === 'Foundry'
            ? ['fab', 'chip-finished'].includes(n.id)
            : false,
      ) ?? stages[0];
    const f = n?.firms.find((f) => f.symbol === symbol);
    if (n && f) jump(n, f);
    else open({ symbol, name: { zh: name, en: name } });
  };
  return (
    <>
      {rows.length > 0 && (
        <div className="ic-evidence">
          <a href={filing} rel="noreferrer" target="_blank">
            NVIDIA FY2026 10-K ↗
          </a>
          <div className="ic-links">
            {rows.map(([symbol, cn, en]) => {
              const target = firm.symbol === 'NVDA' ? symbol : 'NVDA';
              return (
                <button type="button" key={symbol + en} onClick={() => go(target, aliases[target][locale], en)}>
                  {aliases[symbol][locale]} → {aliases.NVDA[locale]} · {zh ? cn : en}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {us && (
        <div className="ic-evidence">
          <button type="button" aria-expanded={query} onClick={() => start(!query)}>
            {zh ? '查询供应商与客户 · 需 Finnhub 授权' : 'Suppliers & customers · Finnhub Premium'}
          </button>
          {query && <Source locale={locale} feed={feed} label="Finnhub" />}
          {feed.value && (
            <div className="ic-links">
              {!feed.value.data.length && <small>{zh ? '没有已知关系' : 'No known relationships'}</small>}
              {feed.value.data.map((r, i) => {
                const label = [
                  r.supplier && (zh ? '供应商' : 'Supplier'),
                  r.customer && (zh ? '客户' : 'Customer'),
                ]
                  .filter(Boolean)
                  .join(' / ');
                const title = [label, r.name, r.symbol, r.country].filter(Boolean).join(' · ');
                const target =
                  chain.nodes.some((n) => n.firms.some((f) => f.symbol === r.symbol)) ||
                  (r.country === 'US' && /^[A-Z][A-Z0-9-]{0,9}$/.test(r.symbol));
                return target ? (
                  <button type="button" key={i} onClick={() => go(r.symbol, r.name)}>
                    {title}
                  </button>
                ) : (
                  <span key={i}>{title}</span>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
}
