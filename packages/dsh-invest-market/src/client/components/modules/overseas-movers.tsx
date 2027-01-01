import { CARD_SCENES } from '../../card-scenes.ts';
import { HK_MOVERS_PARAMS, US_MOVERS_PARAMS } from '../../dataset-params.ts';
import type { ModulePrefsView } from '../../module-prefs.ts';
import { ModuleTile } from '../module-slot.tsx';
import { RankProfile } from '../rank-profile.tsx';
import type { ReactNode } from 'react';
import { formatPct, formatPrice, toneOf } from '../../format.ts';
import type { Translate } from '../../i18n.ts';
import type { OverseasMoverRow, OverseasMoversPayload } from '../../market-data.ts';
import type { MarketTabProps } from '../../types.ts';
import { useDataset } from '../../use-dataset.ts';
import {
  Row,
  Section,
  SectionBody,
  SkeletonRows,
  dataChip,
  maybeChip,
  retryActionOf,
  useLocale,
} from './shared.tsx';

/** 一张榜的行。 */
function MoverRows(props: {
  readonly rows: readonly OverseasMoverRow[];
  readonly t: Translate;
  readonly locale: string;
  readonly unavailable: boolean;
  readonly emptyHint: string;
  readonly onOpen?: (row: OverseasMoverRow) => void;
  readonly openLabelOf?: (row: OverseasMoverRow) => string;
}): ReactNode {
  const { rows, t, locale, unavailable, emptyHint, onOpen, openLabelOf } = props;
  if (unavailable) {
    return <p className="dsh-invest-market-valuation-empty">{emptyHint}</p>;
  }
  if (rows.length === 0) {
    return <p className="dsh-invest-market-valuation-empty">{t('state.emptyHint')}</p>;
  }
  return (
    <>
      <RankProfile t={t} locale={locale} values={rows.map(row => row.changePct)} />
      <ul className="dsh-invest-market-rows">
        {rows.map((row, index) => (
          <Row
            key={row.code}
            rank={index + 1}
            name={row.name}
            code={row.code}
            tone={toneOf(row.changePct)}
            primary={formatPct(row.changePct)}
            secondary={formatPrice(row.price, locale)}
            {...(onOpen === undefined
              ? {}
              : {
                openLabel: openLabelOf?.(row),
                onOpen: () => { onOpen(row); },
              })}
          />
        ))}
      </ul>
    </>
  );
}

/** 同一市场的两张榜共用一次订阅，任一张可见就继续接收整帧。 */
export function OverseasMoversBoard({ market, page, prefs, visible = true }: {
  market: 'hk' | 'us';
  page: Pick<MarketTabProps, 'data' | 'nonce' | 'localeSource' | 'onOpenInstrument'>;
  prefs: ModulePrefsView;
  visible?: boolean;
}) {
  const global = prefs.pageKey === 'global';
  const gainers = global ? `global.${market}Gainers` as const : `${market}.gainers` as const;
  const losers = global ? `global.${market}Losers` as const : `${market}.losers` as const;
  const state = useDataset<OverseasMoversPayload>(
    page.data, CARD_SCENES[gainers][0], market === 'hk' ? HK_MOVERS_PARAMS : US_MOVERS_PARAMS, page.nonce,
    { enabled: prefs.enabled(gainers) || prefs.enabled(losers), visible },
  );
  const { t, locale } = useLocale(page.localeSource);
  const { onOpenInstrument } = page;
  const board = (which: 'gainers' | 'losers') => (
    <ModuleTile prefs={prefs} id={which === 'gainers' ? gainers : losers}>
      <Section kind={`${market}-${which}`} title={t(`movers.${market}${which === 'gainers' ? 'Gainers' : 'Losers'}`)}
        chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
        <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={5} />}>
          {value => (
            <MoverRows
              rows={value[which]}
              t={t}
              locale={locale}
              unavailable={value.unavailable.includes(which)}
              emptyHint={t(`movers.${market}Empty`)}
              {...(onOpenInstrument && {
                openLabelOf: row => t('instrument.open', { name: row.name }),
                onOpen: row => onOpenInstrument({
                  venue: market === 'hk' ? 'eastmoney.hk.stock' : 'eastmoney.us.stock',
                  ticker: market === 'hk' ? row.code : row.code.toUpperCase(),
                  template: 'market:index', name: row.name, price: row.price, changePct: row.changePct,
                }),
              })}
            />
          )}
        </SectionBody>
      </Section>
    </ModuleTile>
  );
  return <>{board('gainers')}{board('losers')}</>;
}
