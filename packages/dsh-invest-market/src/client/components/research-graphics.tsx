import type { ResearchRow } from '../../shared/research-scenes.ts';
import type { Translate } from '../i18n.ts';

const day = 86_400_000;
const palette = ['var(--market-accent)', '#9172db', '#36aaa1', 'var(--market-warn)'];

/** Calendar days to the final trading date, not a count of exchange sessions. */
export function ContractTimeline({ listed, lastTrade, t }: { listed: string; lastTrade: string; t: Translate }) {
  const start = Date.parse(listed);
  const end = Date.parse(lastTrade);
  if (!(end > start)) return null;
  const today = Math.floor((Date.now() + 28_800_000) / day) * day;
  const remaining = Math.round((end - today) / day);
  const label = today < start ? t('insight.upcoming') : remaining < 0 ? t('insight.ended')
    : remaining === 0 ? t('insight.lastDay') : t('insight.daysLeft', { count: remaining });
  const x = Math.max(0, Math.min(1, (today - start) / (end - start))) * 92 + 4;
  return <div className="dsh-invest-market-timeline" data-near={today >= start && remaining >= 0 && remaining <= 7}>
    <svg viewBox="0 0 100 10" aria-hidden="true">
      <path d="M4 5H96" stroke="var(--market-divider)" strokeWidth="2" strokeLinecap="round" />
      <path d={'M4 5H' + x} stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="96" cy="5" r="2" fill="var(--market-muted)" />
      <circle cx={x} cy="5" r="4" fill="currentColor" opacity=".2" />
      <circle cx={x} cy="5" r="2.2" fill="currentColor" />
    </svg>
    <span>{label}</span>
  </div>;
}

/** A gap is unreported weight. Never renormalize partial disclosure to 100%. */
export function Allocation({ row, locale, t }: { row: ResearchRow; locale: string; t: Translate }) {
  const facts = row.facts ?? [];
  const values = facts.map(f => typeof f.value === 'number' && f.format === 'percent' ? f.value : 0);
  const total = values.reduce((sum, n) => sum + n, 0);
  const show = total > 0 && total <= 100.02 && values.every(n => n >= 0);
  return <div className="dsh-invest-market-allocation">
    {show && <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="42" fill="none" stroke="var(--market-border)" strokeWidth="11" />
      {values.map((n, i) => n > 0 && <circle key={i} cx="50" cy="50" r="42" pathLength="100" transform="rotate(-90 50 50)"
        strokeWidth="11" fill="none" stroke={palette[i % palette.length]} strokeDasharray={n + ' 100'}
        strokeDashoffset={-values.slice(0, i).reduce((sum, v) => sum + v, 0)} />)}
      <text x="50" y="48" fill="var(--market-text-soft)" fontSize="11" textAnchor="middle">{t('insight.reported')}</text>
      <text x="50" y="65" fill="var(--market-text)" fontSize="15" textAnchor="middle">{Number(total.toFixed(2))}%</text>
    </svg>}
    <dl>{facts.map((f, i) => <div key={f.en}>
      <dt><i style={{ background: palette[i % palette.length] }} />{locale.startsWith('zh') ? f.zh : f.en}</dt>
      <dd>{typeof f.value === 'number' ? f.value.toFixed(2) + '%' : f.value ?? '—'}</dd>
    </div>)}</dl>
  </div>;
}

type Bar = { open: number; high: number; low: number; close: number; volume: number; row: ResearchRow };

export function priceBars(rows: ResearchRow[]): Bar[] | undefined {
  const bars: Bar[] = [];
  for (const row of rows) {
    const cell = (key: string) => row.facts?.find(f => f.metric === key)?.value;
    const open = cell('open');
    const high = cell('high');
    const low = cell('low');
    const close = row.facts?.find(f => f.trend)?.value;
    const volume = cell('volume');
    if (typeof open !== 'number' || typeof high !== 'number' || typeof low !== 'number' ||
      typeof close !== 'number' || typeof volume !== 'number' || volume < 0 ||
      high < Math.max(open, close) || low > Math.min(open, close)) return undefined;
    bars.push({ open, high, low, close, volume, row });
  }
  return bars.reverse();
}

export function Candles({ bars, low, high, locale }: { bars: Bar[]; low: number; high: number; locale: string }) {
  const maxVolume = Math.max(1, ...bars.map(bar => bar.volume));
  const y = (n: number) => high === low ? 48 : 4 + 88 * (high - n) / (high - low);
  const step = 600 / bars.length;
  const w = Math.min(14, step * .68);
  const labels = (row: ResearchRow) => row.facts?.filter(f => f.metric || f.trend)
    .map(f => (locale.startsWith('zh') ? f.zh : f.en) + ' ' + f.value).join(' · ');
  return <svg className="dsh-invest-market-candles" role="img" aria-label={labels(bars[bars.length - 1]!.row)}
    viewBox="0 0 600 132" preserveAspectRatio="none">
    <path d="M0 48H600 M0 98H600" stroke="var(--market-border)" strokeDasharray="3 4" />
    {bars.map(({ open, high, low, close, volume, row }, i) => {
      const h = volume / maxVolume * 28;
      return <g key={i} transform={'translate(' + (i + .5) * step + ' 0)'}
        data-direction={close > open ? 'up' : close < open ? 'down' : 'flat'} fill="currentColor">
        <title>{row.name} · {labels(row)}</title>
        <rect x={-step / 2} width={step} height="132" fill="transparent" />
        <line x1="0" x2="0" y1={y(high)} y2={y(low)} stroke="currentColor" vectorEffect="non-scaling-stroke" />
        <rect x={-w / 2} y={y(Math.max(open, close))} width={w} height={Math.max(1, Math.abs(y(open) - y(close)))} />
        <rect x={-w / 2} y={132 - h} width={w} height={h} opacity=".55" />
      </g>;
    })}
  </svg>;
}
