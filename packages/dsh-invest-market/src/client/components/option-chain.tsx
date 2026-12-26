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
      <span>{row.name} · {row.code}</span>
      <span>{t('options.oi')} {row.openInterest == null ? '—' : formatCount(row.openInterest, locale)}</span>
      <span>{t('options.volume')} {row.volume == null ? '—' : formatCount(row.volume, locale)}</span>
      <span>{t('options.iv')} {row.ivPct == null ? '—' : row.ivPct.toFixed(2) + '%'}</span>
      <span>{t('options.delta')} {row.delta?.toFixed(4) ?? '—'}</span>
    </details>
  ))}</td>;
}

/** 只订阅当前标的的近月，切换品种与切换合约目录时退订。 */
export function OptionChain({ ctx }: { ctx: MarketTabProps }): ReactNode {
  const { t, locale } = useLocale(ctx.localeSource);
  const [underlying, select] = useState<string>(OPTION_UNDERLYINGS[0]);
  const state = useDataset<OptionChainPayload>(ctx.data, SCENE_OPTION_CHAIN, { underlying }, ctx.nonce,
    { scene: true, enabled: ctx.active });
  return (
    <Section kind="option-chain" title={t('options.near')} chips={maybeChip(dataChip(t, state, locale))}
      retry={retryActionOf(t, state)}>
      <div className="dsh-invest-market-segments" role="group" aria-label={t('options.underlying')}>
        {OPTION_UNDERLYINGS.map(code => (
          <button type="button" className="dsh-invest-market-segment" key={code}
            aria-pressed={code === underlying} onClick={() => select(code)}>{t(`options.${code}`)} · {code}</button>
        ))}
      </div>
      <SectionBody state={state} t={t} closed={false}>
        {value => !value.rows.length ? <p className="dsh-invest-market-empty">{t('options.emptyHint')}</p> : (
          <table className="dsh-invest-market-chain">
            <caption>{value.underlying} · {value.month} · {t('options.inspect')}</caption>
            <thead><tr>
              <th scope="col">{t('options.call')}</th>
              <th scope="col">{t('options.strike')}</th>
              <th scope="col">{t('options.put')}</th>
            </tr></thead>
            <tbody>{strikesOf(value.rows).map(group => (
              <tr key={group.month + '/' + group.strike}>
                <Contracts rows={group.call} t={t} locale={locale} />
                <th scope="row">{value.months.length > 1 && <small>{group.month} </small>}{group.strike.toFixed(4)}</th>
                <Contracts rows={group.put} t={t} locale={locale} />
              </tr>
            ))}</tbody>
          </table>
        )}
      </SectionBody>
    </Section>
  );
}
