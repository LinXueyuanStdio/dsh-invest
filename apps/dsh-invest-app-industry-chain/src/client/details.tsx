import { useId, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpRight, ArrowUpDown, RefreshCw, Search } from 'lucide-react';
import { SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives';
import type { InvestDataApi } from 'dsh-invest/client/service';
import {
  type Chain,
  type Station,
  type Company,
  type Language,
  adjacent,
  companies,
  domestic,
  codeOf,
  regionOf,
  marketNames,
  type Material,
} from '../shared/chains.ts';
import { aggregate, compare, contracts, delta, finite, type Daily, type Quote } from '../shared/market.ts';
import { amount, pct, price, tone } from './format.ts';
import { useFeed } from './data.ts';

interface Props {
  chain: Chain;
  locale: Language;
  quotes: Map<string, Quote>;
  selected: Station;
  jump: (n: Station, f?: Company) => void;
}
export function Source({
  feed,
  locale,
  label,
}: {
  feed: ReturnType<typeof useFeed>;
  locale: Language;
  label: string;
}) {
  const zh = locale === 'zh';
  const empty = feed.value && (
    ('points' in feed.value && !feed.value.points.length) ||
    ('quotes' in feed.value && !feed.value.quotes.length) ||
    ('rows' in feed.value && !feed.value.rows.length)
  );
  const message = {
    loading: zh ? '连接中' : 'Loading',
    idle: '',
    ready: empty ? (zh ? '暂无数据' : 'No data') : '',
    error: feed.error === 'unconfigured' ? (zh ? '未配置' : 'Not configured') : (zh ? '不可用' : 'Unavailable'),
    stale: zh ? '旧数据' : 'Stale',
  }[feed.state];
  return (
    <span className="ic-source" data-state={feed.state}>
      {feed.source ?? label} {message}
      {(feed.state === 'stale' || feed.state === 'error') && (
        <button type="button" title={zh ? '重试' : 'Retry'} onClick={feed.refresh}>
          <RefreshCw />
        </button>
      )}
    </span>
  );
}

export function CompanyTable({ chain, locale, quotes, selected, jump }: Props) {
  const zh = locale === 'zh',
    id = useId();
  const [filter, filterBy] = useState('all');
  const [market, setMarket] = useState('');
  const [query, search] = useState('');
  const fields = {
    name: zh ? '公司' : 'Company',
    node: zh ? '环节' : 'Stage',
    price: zh ? '最新价（本币）' : 'Last (local)',
    changePct: zh ? '涨跌幅' : 'Change',
    amount: zh ? 'A 股成交额' : 'CN Value',
  };
  type Field = keyof typeof fields;
  const [sort, setSort] = useState<{ field: Field; asc: boolean }>({ field: 'changePct', asc: false });
  const items = chain.nodes
    .flatMap((node) =>
      node.firms.map((firm) => {
        const q = quotes.get(firm.symbol);
        return {
          node: node.name[locale],
          name: firm.name[locale],
          station: node,
          firm,
          currency: q?.currency ?? (domestic(firm.symbol) ? 'CNY' : ''),
          price: q?.price,
          changePct: q?.changePct,
          amount: q?.amount,
          time: q?.marketTime,
        };
      }),
    )
    .filter((row) => {
      if (market && regionOf(row.firm.symbol) !== market) return false;
      if (filter === 'up' && !(finite(row.changePct) && row.changePct > 0)) return false;
      if (filter === 'down' && !(finite(row.changePct) && row.changePct < 0)) return false;
      if (filter === 'here' && row.station !== selected) return false;
      return [
        row.firm.name.zh,
        row.firm.name.en,
        row.firm.alias,
        row.firm.symbol,
        row.firm.listing?.name,
        row.firm.listing?.venue,
        row.node,
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim());
    })
    .sort((a, b) => {
      if (sort.field === 'price' && finite(a.price) && finite(b.price) && a.currency !== b.currency)
        return a.currency.localeCompare(b.currency);
      return compare(a[sort.field], b[sort.field], sort.asc);
    });
  return (
    <>
      <div className="ic-filters">
        <SegmentedControl
          id={id}
          label={zh ? '公司筛选' : 'Filter companies'}
          value={filter}
          onChange={filterBy}
          options={[
            { value: 'all', label: zh ? '全部' : 'All' },
            { value: 'here', label: zh ? '本环节' : 'Selected' },
            { value: 'up', label: zh ? '上涨' : 'Up' },
            { value: 'down', label: zh ? '下跌' : 'Down' },
          ]}
        />
        <label>
          <Search />
          <input
            type="search"
            value={query}
            placeholder={zh ? '公司、代码或环节' : 'Company, ticker or stage'}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      </div>
      <div className="ic-markets">
        <button type="button" aria-pressed={!market} onClick={() => setMarket('')}>
          {zh ? '全球' : 'World'}
        </button>
        {Array.from(new Set(companies(chain).map((f) => regionOf(f.symbol)))).map((m) => (
          <button key={m} type="button" aria-pressed={market === m} onClick={() => setMarket(m)}>
            {marketNames[m][locale]}
          </button>
        ))}
        <small>
          {new Set(items.map((r) => r.firm.symbol)).size} {zh ? '家' : 'stocks'} · {items.length}{' '}
          {zh ? '项关联' : 'links'}
        </small>
      </div>
      <div role="tabpanel" id={id + '-' + filter + '-panel'} aria-labelledby={id + '-' + filter}>
        <table className="ic-table">
          <thead>
            <tr>
              {(Object.keys(fields) as Field[]).map((field) => {
                const Icon = field !== sort.field ? ArrowUpDown : sort.asc ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={field}
                    aria-sort={sort.field === field ? (sort.asc ? 'ascending' : 'descending') : 'none'}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSort({
                          field,
                          asc: sort.field === field ? !sort.asc : field === 'name' || field === 'node',
                        })
                      }
                    >
                      {fields[field]}
                      <Icon />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr
                key={row.firm.symbol + row.station.id}
                title={row.firm.listing?.name}
                data-current={row.station === selected}
                onClick={() => jump(row.station, row.firm)}
              >
                <td>
                  <button type="button">
                    {row.name}
                    <small>{row.firm.symbol.toUpperCase()}</small>
                  </button>
                </td>
                <td>{row.node}</td>
                <td>
                  {price(row.price)} {row.currency}
                  <small>{row.time?.slice(5, 16)}</small>
                </td>
                <td style={{ color: tone(row.changePct) }}>{pct(row.changePct)}</td>
                <td>{amount(row.amount, zh)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!items.length && <p>{zh ? '没有符合条件的公司' : 'No matching companies'}</p>}
      </div>
    </>
  );
}

function Intraday({ prices, base }: { prices: number[]; base?: number }) {
  const min = Math.min(...prices, base ?? Infinity),
    max = Math.max(...prices, base ?? -Infinity);
  const y = (p: number) => (max === min ? 28 : 52 - ((p - min) / (max - min)) * 48);
  const d = prices.map((p, i) => (i === 0 ? 'M' : 'L') + (i / (prices.length - 1)) * 240 + ' ' + y(p)).join(' ');
  const id = useId();
  return (
    <svg
      viewBox="0 0 240 56"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="ic-spark"
      style={{ color: (base ? tone(prices.at(-1)! - base) : undefined) ?? 'var(--ic-accent)' }}
    >
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".29" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + 'L240 56H0Z'} fill={'url(#' + id + ')'} />
      {base !== undefined && (
        <path d={'M0 ' + y(base) + 'h240'} stroke="currentColor" opacity=".55" strokeDasharray="3 4" />
      )}
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
export function Profile({
  chain,
  locale,
  selected: n,
  quotes,
  jump,
  data,
  company,
  open,
  expanded,
  connections,
  details,
}: Props & {
  data: InvestDataApi;
  company: Company;
  open: (f: Company) => void;
  expanded: boolean;
  details: Map<string, Quote>;
  connections: ReactNode;
}) {
  const zh = locale === 'zh',
    q = details.get(company.symbol),
    stats = aggregate(n, quotes);
  const local = domestic(company.symbol),
    ticker = codeOf(company.symbol);
  const trend = useFeed(data, 'chain:trend', local ? { ticker } : null, 320);
  const flow = useFeed(data, 'chain:flow', local ? { ticker, venue: 'tencent', days: 5 } : null, 480);
  const points = trend.value?.points ?? [];
  const flows = flow.value?.points ?? [];
  const sameDay = q && q.marketTime.slice(0, 10) === points.at(-1)?.time.slice(0, 10);
  const baseline = trend.value?.previousClose ?? (sameDay ? q?.previousClose : undefined);
  const net = flows.at(-1);
  return (
    <>
      <div className="ic-summary">
        <section>
          <div className="ic-line">
            <h2>{n.name[locale]}</h2>
            <strong style={{ color: tone(stats.change) }}>{pct(stats.change)}</strong>
            <small>
              {zh ? '等权' : 'Equal wt.'} {stats.count}/{n.firms.length}
            </small>
          </div>
          <p>{n.note[locale]}</p>
          {chain.parent && (
            <small>
              {adjacent(chain, n)
                .map((a) => (n.inputs.includes(a.id) ? '↑ ' : '↓ ') + a.name[locale])
                .join(' · ')}
            </small>
          )}
        </section>
        <section className="ic-firms">
          {n.firms.map((f) => {
            const r = details.get(f.symbol);
            return (
              <button
                title={f.match?.term ?? f.listing?.name}
                key={f.symbol}
                type="button"
                aria-pressed={company === f}
                onClick={() => jump(n, f)}
              >
                <b>
                  {f.match && <i className="ic-dot" />}
                  {f.name[locale]}
                </b>
                <small>{codeOf(f.symbol)}</small>
                <span>
                  {price(r?.price)} {r?.currency}
                </span>
                <strong style={{ color: tone(r?.changePct) }}>{pct(r?.changePct)}</strong>
              </button>
            );
          })}
        </section>
        <section>
          <div className="ic-line">
            <button type="button" className="ic-link" onClick={() => open(company)}>
              {company.name[locale]}
              <ArrowUpRight />
            </button>
            <small>{points.at(-1)?.time ?? q?.marketTime ?? '—'}</small>
          </div>
          {!local ? (
            <>
              <small>
                Yahoo · {zh ? '近一个月日线' : '1 month · daily'} · {q?.currency}
              </small>
              {q?.closes && q.closes.length > 1 ? (
                <Intraday prices={q.closes} />
              ) : (
                <div className="ic-placeholder">{zh ? '暂无海外行情' : 'No quote available'}</div>
              )}
            </>
          ) : points.length >= 2 ? (
            <Intraday base={baseline} prices={points.map((p) => p.price)} />
          ) : (
            <div className="ic-placeholder">
              {zh ? '分时' : 'Intraday'} <Source feed={trend} label={zh ? '分时行情' : 'Trend'} locale={locale} />
              {trend.state === 'ready' ? ' —' : ''}
            </div>
          )}
          {local && (
            <div className="ic-line">
              <small>
                {!net && flow.state === 'error' && finite(q?.turnover)
                  ? zh
                    ? '换手率 ' + price(q.turnover) + '%'
                    : 'Turnover ' + price(q.turnover) + '%'
                  : zh
                    ? '主力净流入'
                    : 'Main net flow'}{' '}
                {net?.date}
              </small>
              {net ? (
                <strong style={{ color: tone(net.mainNet) }}>{amount(net.mainNet, zh)}</strong>
              ) : (
                <Source feed={flow} locale={locale} label={zh ? '资金流' : 'Fund flow'} />
              )}
            </div>
          )}
          {(flow.state === 'stale' || trend.state === 'stale') && (
            <small>{zh ? '含旧数据' : 'Includes stale data'}</small>
          )}
        </section>
      </div>
      {expanded && (
        <>
          <div className="ic-links">
            {adjacent(chain, n).map((other) => (
              <button type="button" key={other.id} onClick={() => jump(other)}>
                <small>{n.inputs.includes(other.id) ? (zh ? '上游' : 'Input') : zh ? '下游' : 'Output'}</small>
                {other.name[locale]}{' '}
                <span style={{ color: tone(aggregate(other, quotes).change) }}>
                  {pct(aggregate(other, quotes).change)}
                </span>
              </button>
            ))}
          </div>
          <div className="ic-line">
            <b>
              {company.name[locale]} · {company.symbol.toUpperCase()}
            </b>
            <small>{q?.marketTime}</small>
          </div>
          <p className="ic-listing">
            {company.listing
              ? [
                  company.listing.name,
                  company.listing.venue,
                  company.listing.ticker,
                  company.listing.status === 'halted'
                    ? zh
                      ? '停牌'
                      : 'Halted'
                    : company.listing.status === 'delisted'
                      ? zh
                        ? '已退市'
                        : 'Delisted'
                      : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
              : zh
                ? '目录未匹配 · 参考代码'
                : 'Unmatched · reference ticker'}{' '}
            · {q?.currency ?? (local ? 'CNY' : '')}
          </p>
          {connections}
          {!local ? (
            <div className="ic-figures">
              {(zh
                ? ['最新价', '涨跌幅', '最高', '最低', '成交量']
                : ['Last', 'Change', 'High', 'Low', 'Volume']
              ).map((name, i) => (
                <div key={name}>
                  <small>{name}</small>
                  <b>
                    {[price(q?.price), pct(q?.changePct), price(q?.high), price(q?.low), amount(q?.volume, zh)][i]}
                  </b>
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="ic-figures">
                {(zh ? ['昨收', '今开', '最高', '最低', '成交额'] : ['Prev', 'Open', 'High', 'Low', 'Value']).map(
                  (name, i) => (
                    <div key={name}>
                      <small>{name}</small>
                      <b>
                        {i === 4 ? amount(q?.amount, zh) : price([q?.previousClose, q?.open, q?.high, q?.low][i])}
                      </b>
                    </div>
                  ),
                )}
              </div>
              <div className="ic-figures">
                {(zh
                  ? ['总市值', '市盈率 TTM', '市净率', '换手率', '量比']
                  : ['Mkt cap', 'P/E TTM', 'P/B', 'Turnover', 'Vol. ratio']
                ).map((name, i) => (
                  <div key={name}>
                    <small>{name}</small>
                    <b>
                      {
                        [
                          amount(finite(q?.marketCapYi) ? q.marketCapYi * 1e8 : undefined, zh),
                          price(q?.pe),
                          price(q?.pb),
                          finite(q?.turnover) ? price(q.turnover) + '%' : '—',
                          price(q?.vr),
                        ][i]
                      }
                    </b>
                  </div>
                ))}
              </div>
              <div className="ic-line">
                <b>{zh ? '近五个交易日主力净流入' : 'Recent main net flows'}</b>
                <Source feed={flow} locale={locale} label="Eastmoney" />
              </div>
              <div className="ic-figures">
                {flows.map((p) => (
                  <div key={p.date}>
                    <small>{p.date.slice(5)}</small>
                    <b style={{ color: tone(p.mainNet) }}>{amount(p.mainNet, zh)}</b>
                  </div>
                ))}
              </div>
              <small>
                {baseline
                  ? zh
                    ? '分时虚线为昨收 · '
                    : 'Dashed line = previous close · '
                  : zh
                    ? '分时 · '
                    : 'Intraday · '}
                <Source feed={trend} locale={locale} label={zh ? '分时行情' : 'Trend'} />
              </small>
            </>
          )}
        </>
      )}
    </>
  );
}

export function Materials({
  chain,
  locale,
  gfex,
  shfe,
}: {
  chain: Chain;
  locale: Language;
  gfex?: Daily;
  shfe?: Daily;
}) {
  const zh = locale === 'zh';
  const all = chain.nodes.filter((n) => n.commodity);
  return (
    <>
      <p>
        {zh
          ? '各品种按成交量列出前三份有结算价的合约，涨跌相对昨结。期货不代表现货或加工品售价。'
          : 'Top three settled contracts by volume. Change is versus previous settlement. Futures differ from spot and finished goods.'}
      </p>
      {all.map((n) => {
        const code = n.commodity as Material;
        const day = ['lc', 'si', 'ps'].includes(code) ? gfex : shfe;
        const rows = contracts(day, code).slice(0, 3);
        return (
          <section className="ic-contracts" key={code}>
            <div className="ic-line">
              <b>
                {code === 'ag' ? (zh ? '白银 · 银浆原料' : 'Silver for paste') : n.name[locale]} ·{' '}
                {code.toUpperCase()}
              </b>
              <small>
                {day?.date} · {code === 'ag' ? 'CNY/kg' : 'CNY/t'}
              </small>
            </div>
            {rows.length ? (
              <table className="ic-table">
                <thead>
                  <tr>
                    {(zh
                      ? ['合约', '结算价', '涨跌幅', '成交量', '持仓量']
                      : ['Contract', 'Settle', 'Change', 'Volume', 'OI']
                    ).map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.symbol}>
                      <td>{r.symbol.toUpperCase()}</td>
                      <td>{price(r.settle)}</td>
                      <td style={{ color: tone(delta(r)) }}>{pct(delta(r))}</td>
                      <td>{r.volume?.toLocaleString() ?? '—'}</td>
                      <td>{r.openInterest?.toLocaleString() ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <small>{zh ? '暂无结算数据' : 'No settlements'}</small>
            )}
          </section>
        );
      })}
    </>
  );
}
