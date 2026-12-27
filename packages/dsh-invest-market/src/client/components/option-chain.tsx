import { ScenePanel } from './module-slot.tsx';
import { useState, type ReactNode } from 'react';
import { SCENE_OPTION_CHAIN } from '../../shared/instrument-scenes.ts';
import { formatCount, formatPct, toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';
import { OPTION_UNDERLYINGS } from '../instrument-link.ts';
import type { OptionChainPayload, OptionContract } from '../market-data.ts';
import type { MarketTabProps } from '../types.ts';
import { useDataset } from '../use-dataset.ts';
import { dataChip, maybeChip, retryActionOf, Section, SectionBody, toneClass, useLocale } from './modules/shared.tsx';

/** 同月同档可能有调整合约，保留每一条，不能用行权价当合约 id。 */
function strikesOf(rows: readonly OptionContract[]) {
  const groups = new Map<string, { month: string; strike: number; call: OptionContract[]; put: OptionContract[] }>();
  for (const row of rows) {
    const key = row.month + '/' + row.strike;
    const group = groups.get(key) ?? { month: row.month, strike: row.strike, call: [], put: [] };
    group[row.type].push(row);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.month.localeCompare(b.month) || a.strike - b.strike);
}

function Contracts({ rows, t, locale }: { rows: OptionContract[]; t: Translate; locale: string }) {
  if (!rows.length) return <td>—</td>;
  return <td>{rows.map(row => (
    <details key={row.code}>
      <summary>
        <span>{row.last?.toFixed(4) ?? '—'}</span>
        <span className={toneClass(toneOf(row.changePct))}>{row.changePct == null ? '—' : formatPct(row.changePct)}</span>
      </summary>
      <span className="dsh-invest-market-contract-name">{row.name} · {row.code}</span>
      <span>{t('options.oi')} {row.openInterest == null ? '—' : formatCount(row.openInterest, locale)}</span>
      <span>{t('options.volume')} {row.volume == null ? '—' : formatCount(row.volume, locale)}</span>
      <span>{t('options.iv')} {row.ivPct == null ? '—' : row.ivPct.toFixed(2) + '%'}</span>
      <span>{t('options.delta')} {row.delta?.toFixed(4) ?? '—'}</span>
      <span>Gamma {row.gamma?.toFixed(4) ?? '—'}</span>
      <span>Theta {row.theta?.toFixed(4) ?? '—'}</span>
      <span>Vega {row.vega?.toFixed(4) ?? '—'}</span>
    </details>
  ))}</td>;
}

function Interest({ groups, t, locale }: { groups: ReturnType<typeof strikesOf>; t: Translate; locale: string }) {
  // Adjusted contracts share a strike. Never treat unreported interest as zero.
  if (groups.some(g => [...g.call, ...g.put].some(r => r.openInterest == null || r.openInterest < 0))) return null;
  const sum = (rows: OptionContract[]) => rows.reduce((n, r) => n + r.openInterest!, 0);
  const points = groups.map(g => ({
    strike: g.strike.toFixed(4), call: g.call.length ? sum(g.call) : undefined, put: g.put.length ? sum(g.put) : undefined,
  }));
  const totals = (side: 'call' | 'put') => {
    const values = points.flatMap(p => p[side] == null ? [] : [p[side]]);
    if (!values.length) return undefined;
    const max = Math.max(...values);
    return { total: values.reduce((a, b) => a + b, 0), max,
      peak: max ? points.filter(p => p[side] === max).map(p => p.strike).join(' / ') : '—' };
  };
  const call = totals('call');
  const put = totals('put');
  if (!call || !put || !(call.total + put.total)) return null;
  const max = Math.max(call.max, put.max);
  const percent = 100 * call.total / (call.total + put.total);
  return <div className="dsh-invest-market-interest">
    <div className="dsh-invest-market-interest-totals">
      <small>{groups[0]?.month} · {t('insight.chain')}</small>
      <div><span>{t('options.call')} <b>{formatCount(call.total, locale)}</b></span>
        <span>{t('options.put')} <b>{formatCount(put.total, locale)}</b></span></div>
      <div className="dsh-invest-market-scale" aria-hidden="true">
        <i style={{ width: percent + '%' }} /><i style={{ width: 100 - percent + '%' }} />
      </div>
      <div><span>{percent.toFixed(1)}%</span><span>{(100 - percent).toFixed(1)}%</span></div>
      <div><span>{call.peak}</span><span>{t('insight.peak')}</span><span>{put.peak}</span></div>
    </div>
    <div className="dsh-invest-market-mirror" role="group" aria-label={t('insight.strikes')}>
      {points.map(p => <div key={p.strike}>
        <span>{p.call == null ? '—' : formatCount(p.call, locale)}</span>
        <svg width="100%" height="12" aria-hidden="true">
          {p.call != null && <rect x={100 - p.call / max * 100 + '%'} width={p.call / max * 100 + '%'}
            height="9" y="1" rx="3" fill="var(--market-accent)" opacity={p.call === call.max ? 1 : .55} />}
        </svg>
        <b>{p.strike}</b>
        <svg width="100%" height="12" aria-hidden="true">
          {p.put != null && <rect width={p.put / max * 100 + '%'} height="9" y="1" rx="3" fill="#9775dc" opacity={p.put === put.max ? 1 : .55} />}
        </svg>
        <span>{p.put == null ? '—' : formatCount(p.put, locale)}</span>
      </div>)}
    </div>
  </div>;
}

/** 默认只读近月，用户请求更多月份后在同一份快照里切换。 */
export function OptionChain({ ctx }: { ctx: MarketTabProps }): ReactNode {
  const { t, locale } = useLocale(ctx.localeSource);
  const [underlying, select] = useState<string>(OPTION_UNDERLYINGS[0]);
  const [month, chooseMonth] = useState<string>();
  const params = month === undefined ? { underlying } : { underlying, month: 'all' };
  const state = useDataset<OptionChainPayload>(ctx.data, SCENE_OPTION_CHAIN, params, ctx.nonce,
    { enabled: ctx.active });
  return (
    <ScenePanel scene={SCENE_OPTION_CHAIN}><Section kind="option-chain" title={t(month === undefined ? 'options.near' : 'options.chain')} chips={maybeChip(dataChip(t, state, locale))}
      retry={retryActionOf(t, state)}>
      <div className="dsh-invest-market-segments" role="group" aria-label={t('options.underlying')}>
        {OPTION_UNDERLYINGS.map(code => (
          <button type="button" className="dsh-invest-market-segment" key={code}
            aria-pressed={code === underlying} onClick={() => { select(code); chooseMonth(undefined); }}>{t(`options.${code}`)} · {code}</button>
        ))}
      </div>
      <div className="dsh-invest-market-contract-months">
        <button type="button" className="dsh-invest-market-text-button" aria-pressed={month !== undefined}
          onClick={() => chooseMonth(month === undefined ? '' : undefined)}>
          {t(month === undefined ? 'options.moreMonths' : 'options.near')}
        </button>
        {month !== undefined && state.status === 'ready' && state.value.months.map(id => (
          <button type="button" key={id} className="dsh-invest-market-segment" data-month={id}
            aria-pressed={id === (state.value.months.includes(month) ? month : state.value.month)}
            onClick={() => chooseMonth(id)}>{id}</button>
        ))}
      </div>
      <SectionBody state={state} t={t} closed={false}>
        {value => {
          const selected = month && value.months.includes(month) ? month : value.month;
          const rows = value.rows.filter(row => row.month === selected);
          if (!rows.length) return <p className="dsh-invest-market-empty">{t('options.noContracts')}</p>;
          const groups = strikesOf(rows);
          return <>
            <Interest groups={groups} t={t} locale={locale} />
            <table className="dsh-invest-market-chain" key={selected}>
              <caption>{value.underlying} · {selected} · {t('options.inspect')}</caption>
              <thead><tr>
                <th scope="col">{t('options.call')}</th>
                <th scope="col">{t('options.strike')}</th>
                <th scope="col">{t('options.put')}</th>
              </tr></thead>
              <tbody>{groups.map(group => (
                <tr key={group.month + '/' + group.strike}>
                  <Contracts rows={group.call} t={t} locale={locale} />
                  <th scope="row">{group.strike.toFixed(4)}</th>
                  <Contracts rows={group.put} t={t} locale={locale} />
                </tr>
              ))}</tbody>
            </table>
          </>;
        }}
      </SectionBody>
    </Section></ScenePanel>
  );
}
