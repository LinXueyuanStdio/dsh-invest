/**
 * 账户页按记账币显示权益、多空构成与指标。策略只在各自的组合内展示数据。
 *
 * @module dsh-invest-asset/client/components/hero
 */

import { memo, type ReactElement } from 'react';
import {
  MISSING,
  formatAssetMoney,
  formatMultiple,
  formatShare,
  pnlTone,
} from '../format.ts';
import type { Translate } from '../i18n.ts';
import type {
  AssetComposition,
  AssetConcentration,
  AssetTotals,
} from '../model.ts';
import { StatRow, type StatCell } from './shared.tsx';

/** hero props。 */
export interface AssetHeroProps {
  readonly currency?: string;
  readonly loaded: boolean;
  readonly totals: AssetTotals;
  readonly composition: AssetComposition;
  readonly concentration?: AssetConcentration;
  readonly t: Translate;
}

/** 构成带。 */
function CompositionBand(props: {
  readonly composition: AssetComposition;
  readonly loaded: boolean;
  readonly t: Translate;
}): ReactElement | null {
  const { composition, loaded, t } = props;
  /*
   * 没有持仓时整条带子不画:下面持仓表的空行已经把「没有持仓」说过了,
   * 再画一条空轨道加一句同样的话只是重复。
   */
  if (loaded && composition.gross === 0) return null;
  const has = loaded && composition.gross > 0;
  const longPct = has ? composition.longPct : 0;
  const shortPct = has ? composition.shortPct : 0;
  const longText = t('asset.composition.long', { pct: formatShare(longPct) });
  const shortText = t('asset.composition.short', { pct: formatShare(shortPct) });
  return (
    <div className="dsh-invest-asset-band">
      <div
        className="dsh-invest-asset-band-track"
        role={has ? 'img' : undefined}
        aria-label={has ? t('asset.composition.aria', { long: formatShare(longPct), short: formatShare(shortPct) }) : undefined}
      >
        {has && longPct > 0
          ? <span className="dsh-invest-asset-band-seg is-long" style={{ flexGrow: longPct }} />
          : null}
        {has && shortPct > 0
          ? <span className="dsh-invest-asset-band-seg is-short" style={{ flexGrow: shortPct }} />
          : null}
      </div>
      <div className="dsh-invest-asset-band-legend">
        {has ? (
          <>
            <span className="dsh-invest-asset-band-item">
              <i className="dsh-invest-asset-band-dot is-long" aria-hidden="true" />
              {longText}
            </span>
            <span className="dsh-invest-asset-band-item">
              <i className="dsh-invest-asset-band-dot is-short" aria-hidden="true" />
              {shortText}
            </span>
          </>
        ) : (
          <span className="dsh-invest-asset-band-empty">{MISSING}</span>
        )}
      </div>
    </div>
  );
}

/**
 * 资产 hero。
 * @param props - 见 {@link AssetHeroProps}。
 * @returns hero、构成带与数字行。
 */
function AssetHeroView(props: AssetHeroProps): ReactElement {
  const { loaded, totals, composition, concentration, t } = props;
  const money = (value: number | undefined): string => (loaded ? formatAssetMoney(value, props.currency) : MISSING);
  const signed = (value: number): string => (loaded ? formatAssetMoney(value, props.currency, true) : MISSING);

  const leverage = loaded && totals.equity !== undefined && totals.equity > 0
    ? totals.gross / totals.equity
    : undefined;
  const concentrationShare = concentration?.share;

  const cells: StatCell[] = [];
  cells.push({ key: 'gross', label: t('asset.stat.gross'), value: money(totals.gross) });
  cells.push({ key: 'net', label: t('asset.stat.net'), value: signed(totals.net) });
  cells.push({
    key: 'unrealized',
    label: t('asset.stat.unrealized'),
    value: signed(totals.unrealizedPnl),
    tone: pnlTone(totals.unrealizedPnl),
  });
  cells.push({
    key: 'realized',
    label: t('asset.stat.realized'),
    value: signed(totals.realizedPnl),
    tone: pnlTone(totals.realizedPnl),
  });
  cells.push({
    key: 'leverage',
    label: t('asset.stat.leverage'),
    value: formatMultiple(leverage),
  });
  cells.push({
    key: 'concentration',
    label: t('asset.stat.concentration'),
    value: formatShare(concentrationShare),
    ...(concentration === undefined ? {} : { sub: concentration.instrument.ticker }),
  });

  return (
    <section className="dsh-invest-asset-hero" aria-label={t('asset.hero.equity')}>
      <div className="dsh-invest-asset-hero-main">
        <div className="dsh-invest-asset-hero-label">
          {t('asset.hero.equity')}
        </div>
        <div className="dsh-invest-asset-hero-value">
          {money(totals.equity)}
        </div>
        <div className="dsh-invest-asset-hero-sub">
          <span className="dsh-invest-asset-hero-sub-item">
            {t('asset.hero.cash', { value: money(totals.cash) })}
          </span>
          {loaded && totals.count > 1 ? (
            <span className="dsh-invest-asset-hero-sub-item">
              {t('asset.hero.accounts', { n: totals.count })}
            </span>
          ) : null}
        </div>
      </div>
      <CompositionBand composition={composition} loaded={loaded} t={t} />
      <StatRow cells={cells} />
    </section>
  );
}

/** memo 包装：数字没变的帧不重画 hero。 */
export const AssetHero = memo(AssetHeroView);
