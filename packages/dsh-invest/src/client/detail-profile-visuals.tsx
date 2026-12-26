/** 简况插画和数据图。原始数值仍在事实行和表格里，图形不依赖额外请求。 */
import type { ReactNode } from 'react';
import type { ProfileSection } from '../shared/detail.ts';

type Table = Extract<ProfileSection, { kind: 'table' }>;

/** 资料页抬头：楼群、基金份额或代币，颜色跟随宿主。 */
export function ProfileArt({ sections }: { sections: readonly ProfileSection[] }): ReactNode {
  const fund = sections.some((one) => one.id === 'fund-overview');
  const coin = sections.some((one) => one.id === 'coin-overview' || one.id === 'asset-overview');
  return (
    <svg className="dsh-invest-profile-art" viewBox="0 0 142 72" aria-hidden="true" fill="none" strokeLinejoin="round" strokeLinecap="round">
      <circle cx="96" cy="34" r="30" fill="currentColor" opacity=".09" />
      <circle cx="46" cy="24" r="10" fill="#edb24f" opacity=".75" />
      <path d="M7 53Q31 35 59 48T135 42V64H7Z" fill="currentColor" opacity=".1" />
      <path d="M16 64h119M11 31h13m-4-5h11m84-8h13m-6 5h13" stroke="currentColor" opacity=".48" />
      {fund || coin ? (
        <g stroke="currentColor" strokeWidth="1.5">
          {[0, 1, 2].map((i) => (
            <g key={i} transform={`translate(0 ${-i * 11})`}>
              <path d="M36 45 74 29 112 45V50L74 66 36 50Z" fill="var(--dsw-alias-bg-base, white)" />
              <path d="M36 45 74 29 112 45 74 61Z" fill="currentColor" fillOpacity={0.15 + i * 0.09} />
            </g>
          ))}
          {coin ? <path d="M62 23 74 15 86 23 74 31Z" fill="currentColor" /> :
            <path d="M61 24h4m4-2h6m4-2h8" strokeWidth="3" />}
        </g>
      ) : (
        <g stroke="currentColor" strokeWidth="1.4">
          <path d="M28 63V40h19V27h14v36m45-28h15v28" fill="currentColor" fillOpacity=".13" />
          <path d="M56 63V18L78 8l12 6v49M78 8v55" fill="var(--dsw-alias-bg-base, white)" />
          <path d="M78 8 90 14v49H78Z" fill="currentColor" fillOpacity=".4" />
          {[20, 27, 34, 41, 48, 55].map(y => <path key={y} d={`M61 ${y + 5}l12-5`} />)}
          <path d="M81 63V33l24-7v37Z" fill="var(--dsw-alias-bg-base, white)" />
          <path d="M87 38v20m6-22v22m6-24v24" strokeWidth="2.5" opacity=".7" />
          <path d="M36 46h11m-11 6h11m-11 6h11" />
          <path d="M21 63v-7m92 7v-9m13 9v-5" />
          <g fill="#48b5a6" stroke="none">
            <ellipse cx="21" cy="49" rx="5" ry="9" />
            <ellipse cx="113" cy="45" rx="6" ry="11" />
            <circle cx="126" cy="52" r="6" />
          </g>
        </g>
      )}
    </svg>
  );
}

function amount(text: string | undefined): number | undefined {
  const match = /^([+-]?\d+(?:\.\d+)?)(亿|万|千)?元?$/.exec(text?.replace(/[，,]/g, '').trim() ?? '');
  if (!match) return undefined;
  const value = Number(match[1]) * (match[2] === '亿' ? 1e8 : match[2] === '万' ? 1e4 : match[2] === '千' ? 1e3 : 1);
  return Number.isFinite(value) ? value : undefined;
}

function percentage(text: string | undefined): number | undefined {
  if (!text || !/^\d+(?:\.\d+)?%$/.test(text)) return undefined;
  const value = Number(text.slice(0, -1));
  return value <= 100 ? value : undefined;
}

/** 比例条与原文在同一个单元格。 */
export function ShareBar({ text, max = 100 }: { text: string; max?: number }): ReactNode {
  const value = percentage(text);
  if (value === undefined || max <= 0) return null;
  return (
    <svg aria-hidden="true" className="dsh-invest-profile-share" viewBox="0 0 100 4" preserveAspectRatio="none">
      <rect width="100" height="4" rx="2" fill="currentColor" opacity=".13" />
      <rect width={100 * value / max} height="4" rx="2" fill="currentColor" />
    </svg>
  );
}

export function maxFee(section: ProfileSection): number | undefined {
  if (section.kind !== 'facts' || section.id !== 'fund-fees') return undefined;
  return Math.max(0, ...section.facts.map((fact) => percentage(fact.value) ?? 0));
}

function periodLabel(label: string): string {
  const short = label.replace('一季报', 'Q1').replace(/半年报|中报/, 'H1').replace('三季报', 'Q3');
  return short.replace(/^(\d{4})年?(Q1|H1|Q3|年报)$/, '$1\n$2');
}

/** 同一零线比较营收、归母净利。年份与报告期分行，窄栏也能区分同一年各期。 */
export function FinancialChart({ section, selected, onSelect }: {
  section: Table;
  selected: number;
  onSelect: (index: number) => void;
}): ReactNode {
  if (!section.columns[1] || !section.columns[3]) return null;
  const periods = section.rows.slice(0, 8).map((row, index) => ({
    index,
    label: row[0] ?? '',
    values: [amount(row[1]), amount(row[3])],
    texts: [row[1], row[3]],
  })).reverse();
  if (periods.filter((p) => p.values.some((v) => v !== undefined)).length < 2) return null;
  const values = periods.flatMap((p) => p.values.map((v) => v ?? 0));
  const high = Math.max(0, ...values);
  const span = high - Math.min(0, ...values);
  if (!span || !Number.isFinite(span)) return null;
  const zero = high / span * 100;
  return (
    <div className="dsh-invest-detail-profile-chart" data-testid="stock-detail-financial-chart">
      <div className="dsh-invest-detail-profile-legend">
        <span>{section.columns[1]}</span><span className="is-profit">{section.columns[3]}</span>
      </div>
      <div className="dsh-invest-detail-profile-plot">
        {periods.map(({ label, values, texts, index }) => (
          <button type="button" className="dsh-invest-detail-profile-group" key={index}
            aria-pressed={selected === index} onClick={() => onSelect(index)}
            aria-label={`${label} · ${section.columns[1]} ${texts[0] ?? '—'} · ${section.columns[3]} ${texts[1] ?? '—'}`}>
            <svg viewBox="0 -1 64 102" preserveAspectRatio="none" aria-hidden="true">
              <path d={`M0 ${zero}h64`} stroke="currentColor" opacity=".3" vectorEffect="non-scaling-stroke" />
              {values.map((value, at) => {
                if (value === undefined || value === 0) return null;
                const height = Math.abs(value) / span * 100;
                return (
                  <rect key={at} x={at === 0 ? 10 : 34} y={value < 0 ? zero : zero - height} width="20" height={height}
                    rx="2" fill={at === 0 ? 'var(--profile-blue)' : 'var(--profile-teal)'}>
                    <title>{label} · {section.columns[at === 0 ? 1 : 3]} {texts[at]}</title>
                  </rect>
                );
              })}
            </svg>
            <span>{periodLabel(label)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const COLORS = ['var(--profile-blue)', 'var(--profile-teal)', '#d69a45', '#9776d6', '#d26f91', '#589ccb'];

/** 每一种口径单独成环。未列出的份额保留底色，超出 100% 的组保留原表。 */
export function BusinessChart({ section }: { section: Table }): ReactNode {
  const groups = new Map<string, { label: string; share: number; text: string }[]>();
  for (const [type, label, , text] of section.rows) {
    const share = percentage(text);
    if (!type || !label || !text || share === undefined || share === 0) continue;
    const group = groups.get(type) ?? [];
    group.push({ label, share, text });
    groups.set(type, group);
  }
  const charts = Array.from(groups, ([type, rows]) => {
    let offset = 0;
    const slices = rows.map((row, i) => {
      const start = offset;
      offset += row.share;
      return { ...row, start, color: COLORS[i % COLORS.length] };
    });
    if (offset > 100 + rows.length * 0.005) return null;
    return (
      <div className="dsh-invest-profile-breakdown" key={type}>
        <div className="dsh-invest-profile-ring">
          <svg viewBox="0 0 100 100" fill="none" strokeWidth="13" aria-hidden="true">
            <circle cx="50" cy="50" r="41" stroke="currentColor" opacity=".1" />
            {slices.map(({ share, start, color }, i) =>
              <circle key={i} cx="50" cy="50" r="41" pathLength="100" transform="rotate(-90 50 50)"
                stroke={color} strokeDasharray={`${share} ${100 - share}`} strokeDashoffset={-start} />)}
          </svg>
          <span>{type}</span>
        </div>
        <div>
          {slices.map(({ label, text, color }, i) => (
            <div key={i} className="dsh-invest-profile-slice">
              <i style={{ background: color }} /><span>{label}</span><span>{text}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }).filter(Boolean);
  return charts.length ? <div className="dsh-invest-detail-profile-chart" data-testid="stock-detail-business-chart">{charts}</div> : null;
}
