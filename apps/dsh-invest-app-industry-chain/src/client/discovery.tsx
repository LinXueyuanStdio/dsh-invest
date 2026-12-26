import { useState } from 'react';
import { Search, ArrowUpRight, FileText } from 'lucide-react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import {
  marketNames,
  regionOf,
  adjacent,
  maps,
  type Chain,
  type Company,
  type Language,
  type Station,
} from '../shared/chains.ts';
import { candidateFirm, type Candidate } from '../shared/discovery.ts';
import { useFeed } from './data.ts';
import { Relations } from './relations.tsx';
import { Source } from './details.tsx';

interface Context {
  chain: Chain;
  locale: Language;
  data: InvestDataApi;
  jump: (n: Station, f?: Company) => void;
  open: (f: Company) => void;
}
function Evidence({ chain, data, locale, jump, firm }: Context & { firm: Company }) {
  const zh = locale === 'zh';
  const [active, show] = useState(false);
  const row = firm.listing;
  const feed = useFeed(
    data,
    'chain:evidence',
    active && row ? { chain: chain.id, ticker: row.ticker, venue: row.venue, locale } : null,
  );
  const value = feed.value;
  if (!row) return null;
  return (
    <div className="ic-evidence">
      <button type="button" aria-expanded={active} onClick={() => show(!active)}>
        <FileText />
        {zh ? '查主营与公告' : 'Business & filings'}
      </button>
      {active && (
        <>
          <Source label={row.venue} locale={locale} feed={feed} />
          {value?.stale && <small>{zh ? '含旧数据' : 'Includes stale data'}</small>}
          {value && !value.filings.length && !value.lines.length && (
            <small>{zh ? '暂无主营或公告' : 'No business data or filings'}</small>
          )}
          {value?.matches.map((m) => {
            const n = chain.nodes.find((n) => n.id === m.node);
            return (
              n && (
                <button type="button" key={m.node} onClick={() => jump(n)}>
                  {zh ? '资料提及' : 'Mention'} · {m.term} → {n.name[locale]}
                </button>
              )
            );
          })}
          {value?.lines.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
          {value?.filings.map((f, i) => (
            <p key={i}>
              <small>
                {new Date(f.publishedAt).toLocaleDateString(locale)} · {f.source}{' '}
              </small>
              {f.url ? (
                <a href={f.url} rel="noreferrer" target="_blank">
                  {f.title} ↗
                </a>
              ) : (
                f.title
              )}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
type Group = 'all' | 'direct' | 'here' | 'review';
export function Discovery(
  props: Context & {
    found: Candidate[];
    selected: Station;
    pending: boolean;
    truncated?: boolean;
    revision?: number;
  },
) {
  const { chain, locale, found, selected, jump, open } = props;
  const zh = locale === 'zh';
  const [group, filter] = useState<Group>('all');
  const [region, choose] = useState('');
  const [query, search] = useState('');
  const [count, limit] = useState(40);
  const [inspect, view] = useState('');
  const labels: Record<Group, string> = {
    all: zh ? '全部' : 'All',
    direct: zh ? '产品命中' : 'Products',
    here: selected.name[locale],
    review: zh ? '待核对' : 'Review',
  };
  const direct = (c: Candidate) => !c.stale && c.matches.some((m) => m.kind === 'products');
  const items = found
    .filter((c) => {
      if (
        (group === 'direct' && !direct(c)) ||
        (group === 'review' && direct(c)) ||
        (group === 'here' && !c.matches.some((m) => m.node === selected.id))
      )
        return false;
      if (region && regionOf(c.symbol) !== region) return false;
      if (!query.trim()) return true;
      return [
        c.symbol,
        c.index,
        ...Object.values(c.listing),
        ...c.matches.flatMap((m) => [m.term, chain.nodes.find((n) => n.id === m.node)?.name[locale]]),
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase());
    })
    .sort(
      (a, b) =>
        Number(direct(b)) - Number(direct(a)) ||
        b.matches.length - a.matches.length ||
        a.symbol.localeCompare(b.symbol),
    );
  return (
    <>
      <div className="ic-filters">
        <div className="ic-markets">
          {(Object.keys(labels) as Group[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={group === k}
              onClick={() => {
                filter(k);
                limit(40);
              }}
            >
              {labels[k]}
            </button>
          ))}
        </div>
        <label>
          <Search />
          <input
            type="search"
            placeholder={zh ? '公司、产品、代码或来源' : 'Company, product or source'}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              limit(40);
            }}
          />
        </label>
      </div>
      <div className="ic-markets">
        <button type="button" aria-pressed={!region} onClick={() => choose('')}>
          {zh ? '全球' : 'World'}
        </button>
        {[...new Set(found.map((c) => regionOf(c.symbol)))].sort().map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={region === k}
            onClick={() => {
              choose(k);
              limit(40);
            }}
          >
            {marketNames[k][locale]}
          </button>
        ))}
        <small>
          {items.length} / {found.length}
          {props.truncated ? ' +' : ''} · {zh ? '目录版本' : 'Catalog'} {props.revision ?? '—'}
        </small>
      </div>
      <p>
        {zh
          ? '产品字段匹配的标的进入环节样本。名称、行业、指数成分与过期记录仅供核对。'
          : 'Product matches join the stage sample. Check name, sector, index and stale matches separately.'}
      </p>
      {!items.length && (
        <p>
          {props.pending
            ? zh
              ? '正在读取目录与指数…'
              : 'Reading catalog and indices…'
            : zh
              ? '未找到匹配项，请检查筛选和数据源覆盖。'
              : 'No matches. Check filters and source coverage.'}
        </p>
      )}
      <div className="ic-results">
        {items.slice(0, count).map((c) => {
          const firm = candidateFirm(c),
            r = c.listing;
          return (
            <article key={c.symbol} data-direct={direct(c)}>
              <div>
                <button className="ic-title" type="button" onClick={() => open(firm)}>
                  {firm.name[locale]} <ArrowUpRight />
                </button>
                <small>
                  {c.symbol} · {r.venue} {r.exchange} {c.stale ? (zh ? '旧数据' : 'Stale') : ''}
                </small>
              </div>
              <div>
                <small>
                  {[r.industry, r.industryCode, c.index && 'CSI ' + c.index, c.date].filter(Boolean).join(' · ')}
                </small>
                {r.products && <p>{r.products}</p>}
                {c.matches.map((m) => {
                  const node = chain.nodes.find((n) => n.id === m.node);
                  const linked = !c.stale && m.kind === 'products';
                  return (
                    node && (
                      <button
                        key={m.node}
                        type="button"
                        className="ic-match"
                        data-linked={linked}
                        onClick={() => jump(node, linked ? firm : undefined)}
                      >
                        {m.kind === 'name' ? (zh ? '名称 · ' : 'Name · ') : ''}
                        {m.term} → {node.name[locale]}
                      </button>
                    )
                  );
                })}
              </div>
              <button
                type="button"
                aria-expanded={inspect === c.symbol}
                onClick={() => view(inspect === c.symbol ? '' : c.symbol)}
              >
                {inspect === c.symbol ? (zh ? '收起' : 'Less') : zh ? '核对' : 'Check'}
              </button>
              {inspect === c.symbol && (
                <div className="ic-extra">
                  <p>{[r.aliases, r.isin].filter(Boolean).join(' · ')}</p>
                  <Evidence {...props} firm={firm} />
                  <Relations {...props} firm={firm} />
                </div>
              )}
            </article>
          );
        })}
      </div>
      {items.length > count && (
        <button type="button" className="ic-match" onClick={() => limit(count + 40)}>
          {zh ? '加载更多' : 'More'} · {items.length - count}
        </button>
      )}
    </>
  );
}

const drill: Partial<Record<Station['id'], string>> = {
  poly: 'eg',
  substrate: 'wafer',
  ip: 'ip',
  eda: 'layout',
  mask: 'mask',
  resist: 'resist',
  lithography: 'scanner',
  design: 'logic',
  etch: 'etch',
  deposit: 'cvd',
  inspect: 'check',
  fab: 'finished',
  chem: 'gas',
  memory: 'hbm',
  probe: 'sort',
  carrier: 'abfBoard',
  bond: 'hybrid',
  package: 'cowos',
  test: 'final',
  server: 'server',
  powerChip: 'power',
};
export function Connections(
  props: Context & {
    selected: Station;
    firm?: Company;
    change: (c: Chain, n: Station) => void;
    discover: () => void;
  },
) {
  const { chain, locale, firm, selected, jump, change } = props;
  const zh = locale === 'zh';
  const related = maps.flatMap((c) =>
    c.id === chain.id
      ? []
      : c.nodes
          .filter(
            (n) =>
              n.id === selected.id ||
              (c.parent && drill[selected.id] && 'chip-' + drill[selected.id] === n.id) ||
              (chain.parent && c.id === chain.parent && 'chip-' + drill[n.id] === selected.id),
          )
          .map((n) => ({ n, c })),
  );
  const next = adjacent(chain, selected).flatMap((n) =>
    n.firms
      .filter((f) => f.match && f.symbol !== firm?.symbol)
      .slice(0, 3)
      .map((f) => ({ n, f })),
  );
  return (
    <div className="ic-connections">
      {!firm && (
        <>
          <h2>{selected.name[locale]}</h2>
          <p>{selected.note[locale]}</p>
          <button type="button" className="ic-match" onClick={props.discover}>
            {zh ? '暂无环节样本，查看候选' : 'No stage sample. Explore candidates'} →
          </button>
          <div className="ic-links">
            {adjacent(chain, selected).map((n) => (
              <button key={n.id} type="button" onClick={() => jump(n)}>
                {selected.inputs.includes(n.id) ? '↑' : '↓'} {n.name[locale]}
              </button>
            ))}
          </div>
        </>
      )}
      {related.length > 0 && (
        <div className="ic-links">
          <small>{zh ? '跨图追踪' : 'Other maps'}</small>
          {related.map(({ c, n }) => (
            <button key={c.id} type="button" onClick={() => change(c, n)}>
              {c.name[locale]} → {n.name[locale]}
            </button>
          ))}
        </div>
      )}
      {firm?.listing && (
        <>
          <p>
            {[
              firm.match && (zh ? '产品命中 · ' : 'Product · ') + firm.match.term,
              firm.listing.industry,
              firm.listing.products,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <Evidence key={firm.symbol} {...props} firm={firm} />
        </>
      )}
      {firm && <Relations {...props} key={firm.symbol} firm={firm} />}
      {next.length > 0 && (
        <>
          <p>
            {zh
              ? '相邻工序的产品匹配，仅作研究线索，供货关系待核实。'
              : 'Product matches in adjacent stages. Verify commercial relationships separately.'}
          </p>
          <div className="ic-links">
            {next.map(({ n, f }) => (
              <button type="button" key={n.id + f.symbol} onClick={() => jump(n, f)}>
                {selected.inputs.includes(n.id) ? '↑' : '↓'} {n.name[locale]} · {f.name[locale]}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
