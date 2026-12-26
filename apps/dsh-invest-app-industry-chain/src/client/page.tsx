import { useEffect, useRef, useState, useSyncExternalStore, useId, type CSSProperties } from 'react';
import { Button, SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives';
import {
  ArrowLeft,
  BatteryCharging,
  ChevronDown,
  ChevronUp,
  Maximize,
  Minimize,
  Network,
  Pause,
  Play,
  Sparkles,
  Sun,
  UtilityPole,
  X,
} from 'lucide-react';
import { currentColorScheme, subscribeColorScheme, upDownColorsOf } from 'dsh-invest/client';
import type { InvestDataApi } from 'dsh-invest/client/service';
import {
  adjacent,
  battery,
  chains,
  companies,
  type Company,
  type Focus,
  type Language,
  type Product,
  type Station,
} from '../shared/chains.ts';
import { aggregate, contracts, delta, latest, symbols } from '../shared/market.ts';
import { useFeed } from './data.ts';
import { CompanyTable, Materials, Profile, Source } from './details.tsx';
import { pct, price, tone } from './format.ts';
import { Stage } from './stage.tsx';
import { css } from './styles.ts';

interface Props {
  data: InvestDataApi;
  locale: Language;
  initial?: Focus;
  ask: (prompt: string) => boolean;
  open: (firm: Company) => boolean;
  back?: () => void;
}
const icons = [BatteryCharging, Sun, UtilityPole];
function media() {
  return typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : undefined;
}
function subscribe(listener: () => void) {
  const m = media();
  m?.addEventListener('change', listener);
  return () => m?.removeEventListener('change', listener);
}
const motion = () => media()?.matches ?? false;
type Tab = 'overview' | 'companies' | 'materials';

export function ChainPage({ data, locale, initial, ask, open, back }: Props) {
  const zh = locale === 'zh';
  const reduced = useSyncExternalStore(subscribe, motion, motion);
  const colors = upDownColorsOf(
    useSyncExternalStore(subscribeColorScheme, currentColorScheme, currentColorScheme),
  );
  const [chain, choose] = useState(() => chains.find((c) => c.id === initial?.chain) ?? battery);
  const [pin, setPin] = useState<Product>(initial?.node ?? chain.focus);
  const [preview, hover] = useState<Product | null>(null);
  const [ticker, select] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [level, setLevel] = useState(initial ? 1 : 0);
  const [valueMode, setValueMode] = useState(false);
  const [paused, pause] = useState(false);
  const [full, setFull] = useState(false);
  const [notice, notify] = useState('');
  const page = useRef<HTMLDivElement>(null),
    header = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null),
    scroll = useRef<HTMLDivElement>(null);
  const handle = useRef<number | null>(null);
  const suppress = useRef(false);
  const touch = useRef<number | null>(null);
  const id = useId();
  const selected = chain.nodes.find((n) => n.id === pin) ?? chain.nodes[0]!;
  const active = chain.nodes.find((n) => n.id === preview) ?? selected;
  const company = active.firms.find((f) => f.symbol === ticker) ?? active.firms[0]!;
  const stocks = useFeed(data, 'chain:quotes', symbols(chain));
  const gfex = useFeed(data, 'chain:gfex', chain.id === 'grid' ? null : latest);
  const shfe = useFeed(data, 'chain:shfe', {});
  const firms = companies(chain);
  const quotes = new Map(
    stocks.value?.quotes
      .filter((q) => q.price > 0 && firms.some((f) => f.symbol === q.symbol))
      .map((q) => [q.symbol, q]),
  );
  const rows = Array.from(quotes.values());
  const up = rows.filter((q) => q.changePct > 0).length;
  const down = rows.filter((q) => q.changePct < 0).length;
  const stats = chain.nodes.map((n) => ({ id: n.id, ...aggregate(n, quotes) }));
  const changes = new Map(stats.map((s) => [s.id, s.change]));
  const total = rows.reduce((sum, q) => sum + q.amount, 0);
  const shares = valueMode
    ? new Map(stats.map((s) => [s.id, total > 0 && s.amount !== undefined ? (s.amount / total) * 100 : undefined]))
    : undefined;
  const heat = new Map<Product, string>();
  if (shares) {
    for (const [key, value] of shares)
      if (value !== undefined) heat.set(key, value > 100 / stats.length ? '#ffb144' : '#54b7ff');
  } else {
    for (const [key, value] of changes) if (value) heat.set(key, value > 0 ? colors.up : colors.down);
  }
  const goods = chain.nodes.flatMap((n) => {
    const code = n.commodity;
    if (!code) return [];
    const feed = ['lc', 'si', 'ps'].includes(code) ? gfex : shfe;
    const r = contracts(feed.value, code)[0];
    return [{ n, feed, r, code, label: code === 'ag' ? (zh ? '白银' : 'Silver') : n.name[locale] }];
  });
  const expanded = level === 1;
  const show = (next: Tab) => {
    setTab(next);
    setLevel(1);
    hover(null);
    if (scroll.current) scroll.current.scrollTop = 0;
  };
  const jump = (n: Station, f?: Company) => {
    setPin(n.id);
    select(f?.symbol ?? '');
    hover(null);
    if (tab !== 'overview' || level === -1) show('overview');
    if (scroll.current) scroll.current.scrollTop = 0;
  };
  function resize(direction: number) {
    if (direction > 0 && level < 1) setLevel(1);
    if (direction < 0 && level === 1 && (!scroll.current || scroll.current.scrollTop <= 0)) {
      setLevel(0);
      setTab('overview');
    }
  }
  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement === page.current);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  function fullscreen() {
    const task = full ? document.exitFullscreen() : page.current?.requestFullscreen?.();
    if (!task) notify(zh ? '此环境不支持全屏' : 'Fullscreen unavailable');
    void task?.catch(() => notify(zh ? '全屏请求被拒绝' : 'Fullscreen denied'));
  }
  async function research() {
    const evidence = [active, ...adjacent(chain, active)].map(
      (n) =>
        n.name[locale] +
        ' · ' +
        n.firms
          .map((f) => {
            const q = quotes.get(f.symbol);
            return [f.name[locale], f.symbol, price(q?.price), pct(q?.changePct), q?.marketTime].join(' ');
          })
          .join(' / '),
    );
    const prompt = [
      zh
        ? '研究以下产业链的成本传导与需求变化，说明上下游影响、可能时滞、反例和需要核实的公告。请核实交易日和数据来源，区分事实与假设。图中连线为工艺示意，不代表企业供货关系。'
        : 'Research cost pass-through, demand, lags and counterexamples. Verify dates, sources and filings. Separate evidence from hypotheses. Process links do not imply company supply contracts.',
      chain.name[locale] + ' / ' + active.name[locale] + ' / ' + company.name[locale],
      active.note[locale],
      (stocks.source ?? 'A shares') + ' · ' + stocks.state + ' · CNY',
      ...evidence,
      ...goods.map(({ label, feed, r, code }) =>
        [
          label,
          feed.source,
          feed.state,
          feed.value?.date,
          r?.symbol,
          price(r?.settle),
          code === 'ag' ? 'CNY/kg' : 'CNY/t',
          zh ? '期货结算' : 'futures settlement',
        ].join(' '),
      ),
    ].join('\n');
    if (ask(prompt)) return;
    try {
      await navigator.clipboard.writeText(prompt);
      notify(zh ? '研究提示词已复制' : 'Research prompt copied');
    } catch {
      notify(zh ? '无法打开对话或写入剪贴板' : 'Chat and clipboard unavailable');
    }
  }
  const common = { chain, locale, quotes, selected: active, jump };
  const expandLabel = expanded ? (zh ? '收起面板' : 'Collapse') : zh ? '展开面板' : 'Expand';
  const title = zh ? '产业链' : 'Chain';
  const toggle = () => {
    if (expanded) {
      setLevel(0);
      setTab('overview');
    } else setLevel(1);
  };
  return (
    <div
      className="dsh-invest-chain"
      ref={page}
      style={{ '--ic-up': colors.up, '--ic-down': colors.down } as CSSProperties}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !full && !e.defaultPrevented && !(e.target instanceof HTMLInputElement)) {
          setLevel(0);
          setTab('overview');
          hover(null);
        }
      }}
    >
      <style>{css}</style>
      <div className="ic-space">
        <Stage
          key={chain.id}
          active={active.id}
          colors={heat}
          changes={changes}
          shares={shares}
          chain={chain}
          locale={locale}
          paused={paused}
          reduced={reduced}
          hover={hover}
          pick={(key) => {
            jump(chain.nodes.find((n) => n.id === key)!);
            if ((page.current?.clientWidth ?? 0) < 680) setLevel(1);
          }}
          header={header}
          sheet={sheet}
        />
        <div className="ic-hud" ref={header}>
          <div className="ic-head">
            {back && (
              <button type="button" title={zh ? '返回' : 'Back'} onClick={back}>
                <ArrowLeft />
              </button>
            )}
            <h1>
              <Network />
              {title}
            </h1>
            <div className="ic-switch ic-glass" role="group" aria-label={zh ? '主题' : 'Theme'}>
              {chains.map((c, i) => {
                const Icon = icons[i]!;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={chain === c}
                    onClick={() => {
                      if (c === chain) return;
                      choose(c);
                      setPin(c.focus);
                      hover(null);
                      select('');
                      setLevel(0);
                      setTab('overview');
                    }}
                  >
                    <Icon />
                    {c.name[locale]}
                  </button>
                );
              })}
            </div>
            <div className="ic-tools ic-glass">
              {!reduced && (
                <button
                  type="button"
                  title={paused ? (zh ? '继续流动' : 'Resume') : zh ? '暂停流动' : 'Pause'}
                  onClick={() => pause(!paused)}
                >
                  {paused ? <Play /> : <Pause />}
                </button>
              )}
              <button
                type="button"
                title={full ? (zh ? '退出全屏' : 'Exit fullscreen') : zh ? '全屏' : 'Fullscreen'}
                onClick={fullscreen}
              >
                {full ? <Minimize /> : <Maximize />}
              </button>
            </div>
          </div>
          <div className="ic-pulse" aria-label={zh ? '环节指标与期货结算价' : 'Stage metrics and settlements'}>
            <div className="ic-metrics" role="group" aria-label={zh ? '节点指标' : 'Overlay'}>
              <button type="button" aria-pressed={!valueMode} onClick={() => setValueMode(false)}>
                {zh ? '等权涨跌' : 'Equal weight'}
              </button>
              <button type="button" aria-pressed={valueMode} onClick={() => setValueMode(true)}>
                {zh ? '成交占比' : 'Value share'}
              </button>
            </div>
            <button type="button" onClick={() => show('companies')}>
              <span>
                {zh ? '样本' : 'Stocks'} {quotes.size}/{firms.length}
              </span>
              <strong style={{ color: tone(1) }}>↑ {up}</strong>
              <strong style={{ color: tone(-1) }}>↓ {down}</strong>
              {stocks.state === 'stale' && <small>{zh ? '旧数据' : 'Stale'}</small>}
            </button>
            {goods.map(({ n, feed, r, code, label }) => (
              <button
                key={code}
                type="button"
                title={[r?.symbol, feed.value?.date, code === 'ag' ? 'CNY/kg' : 'CNY/t'].join(' ')}
                onClick={() => {
                  setPin(n.id);
                  show('materials');
                }}
              >
                {label}
                <small>{zh ? '结算' : 'Settle'}</small>
                <b>{r?.settle.toLocaleString() ?? '—'}</b>
                {r && <strong style={{ color: tone(delta(r)) }}>{pct(delta(r))}</strong>}
                {feed.state === 'stale' && <small>{zh ? '旧' : 'Stale'}</small>}
              </button>
            ))}
          </div>
        </div>
        <section
          className="ic-sheet ic-glass"
          ref={sheet}
          data-level={level}
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > 3) resize(e.deltaY);
          }}
          onTouchStart={(e) => {
            touch.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchEnd={(e) => {
            const y = e.changedTouches[0]?.clientY;
            if (touch.current !== null && y !== undefined && Math.abs(touch.current - y) > 36)
              resize(touch.current - y);
            touch.current = null;
          }}
        >
          <div className="ic-bar">
            <button
              type="button"
              className="ic-handle"
              title={expandLabel}
              aria-expanded={expanded}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                handle.current = e.clientY;
                suppress.current = false;
              }}
              onPointerUp={(e) => {
                if (handle.current !== null && Math.abs(handle.current - e.clientY) > 15) {
                  suppress.current = true;
                  if (handle.current > e.clientY) setLevel(1);
                  else {
                    setLevel(expanded ? 0 : -1);
                    setTab('overview');
                  }
                }
                handle.current = null;
              }}
              onPointerCancel={() => {
                handle.current = null;
              }}
              onLostPointerCapture={() => {
                handle.current = null;
              }}
              onClick={(e) => {
                if (!suppress.current || !e.detail) toggle();
                suppress.current = false;
              }}
            />
            <SegmentedControl<Tab>
              id={id}
              label={zh ? '数据面板' : 'Data panel'}
              value={tab}
              onChange={show}
              options={[
                { value: 'overview', label: zh ? '环节' : 'Stage' },
                { value: 'companies', label: zh ? '公司' : 'Stocks' },
                { value: 'materials', label: zh ? '原料' : 'Inputs' },
              ]}
            />
            <div className="ic-status">
              <Source feed={stocks} label="Tencent" locale={locale} />
              {rows.length > 0 && (
                <span>
                  {rows
                    .map((q) => q.marketTime)
                    .sort()
                    .at(-1)}
                </span>
              )}
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="ic-ai"
              title={zh ? 'AI 研究当前环节' : 'Research this stage'}
              onClick={() => void research()}
            >
              <Sparkles />
              AI<span>{zh ? '研究' : ' research'}</span>
            </Button>
            <button type="button" title={expandLabel} onClick={toggle}>
              {expanded ? <ChevronDown /> : <ChevronUp />}
            </button>
            {level !== -1 && (
              <button
                type="button"
                title={zh ? '最小化面板' : 'Minimise'}
                onClick={() => {
                  setLevel(-1);
                  setTab('overview');
                }}
              >
                <X />
              </button>
            )}
          </div>
          <div
            ref={scroll}
            className="ic-body"
            role="tabpanel"
            id={id + '-' + tab + '-panel'}
            aria-labelledby={id + '-' + tab}
            hidden={level === -1}
          >
            {tab === 'overview' && (
              <Profile
                {...common}
                company={company}
                data={data}
                expanded={expanded}
                open={(f) => {
                  if (!open(f)) notify(zh ? '无法打开标的详情' : 'Instrument unavailable');
                }}
              />
            )}
            {tab === 'companies' && <CompanyTable {...common} />}
            {tab === 'materials' && <Materials {...common} gfex={gfex.value} shfe={shfe.value} />}
            {expanded && (
              <footer>
                <Source feed={stocks} label="Tencent" locale={locale} />
                {chain.id !== 'grid' && <Source feed={gfex} label="GFEX" locale={locale} />}
                <Source feed={shfe} label="SHFE" locale={locale} />
                {valueMode && (
                  <p>
                    {zh
                      ? '成交占比为环节内样本成交额占整条链样本成交额的比例，金色标出高于各环节平均占比的节点。'
                      : 'Value share is the fraction of total sample turnover. Gold marks above-average shares.'}
                  </p>
                )}
                <p>
                  {zh
                    ? '等权涨跌为有报价样本股较前收盘的等权涨跌，仅作环节观察。连线为工艺示意，不代表企业供货关系或实际流量。'
                    : 'Stage change averages quoted sample stocks vs previous close. Links illustrate processes, not contracts or volumes.'}
                </p>
              </footer>
            )}
          </div>
        </section>
        {notice && (
          <div className="ic-notice ic-glass" role="status">
            {notice}
          </div>
        )}
      </div>
    </div>
  );
}
