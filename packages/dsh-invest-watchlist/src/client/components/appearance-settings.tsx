import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { CSSProperties, ReactElement } from 'react';
import { CRYPTO_ICON_SVG } from '../crypto-icons.ts';
import { formatPrice, formatSigned, sparkDataUri, sparkPaletteOf, strengthBucketOf, strengthColor } from '../grid.ts';
import { ICON_STYLES } from '../table-prefs.ts';
import type { TableSettingsProps } from './table-settings.tsx';

type AppearanceProps = Pick<TableSettingsProps, 't' | 'prefs' | 'settings' | 'tablePrefs' | 'onTablePrefs' | 'hasFunding'>;
type Toggle = 'fullNames' | 'symbolPanel' | 'summaryRow' | 'colorBySign' | 'colorStrength' | 'candleColors' | 'redNegativeFunding';

// 固定一涨一跌，改配色时方便对照，不依赖当前分组或实时订阅。
const SAMPLES = [
  { code: 'BTC', name: 'Bitcoin', price: 82548.90, pct: 2.86, values: [3, 5, 4, 7, 6, 5, 8, 9, 7, 10, 12, 10, 11, 14] },
  { code: 'ETH', name: 'Ethereum', price: 2422.99, pct: -0.72, values: [12, 10, 11, 8, 7, 9, 6, 7, 5, 4, 6, 5, 2, 3] },
];
const BUCKET = strengthBucketOf(Math.max(...SAMPLES.map((row) => Math.abs(row.pct))));

function RowPreview({ prefs, tablePrefs }: AppearanceProps): ReactElement {
  const palette = sparkPaletteOf({ ...tablePrefs, colorScheme: prefs.colorScheme });
  return (
    <div className="dsh-invest-watchlist-appearance-preview" data-testid="appearance-preview"
      data-density={prefs.status === 'loading' ? undefined : prefs.density}
      style={{ '--wl-up': palette.up, '--wl-down': palette.down } as CSSProperties}>
      {SAMPLES.map(({ code, name, price, pct, values }) => {
        const direction = pct > 0 ? 'up' : 'down';
        const color = !tablePrefs.colorBySign ? 'var(--wl-text)'
          : tablePrefs.colorStrength ? strengthColor(direction, pct, BUCKET) : palette[direction];
        return (
          <div key={code} className="dsh-invest-watchlist-appearance-sample">
            <div>
              {tablePrefs.iconStyle !== 'hide' && (
                <img alt="" width="22" height="22" data-icon={tablePrefs.iconStyle}
                  src={`data:image/svg+xml,${encodeURIComponent(CRYPTO_ICON_SVG[code]!)}`} />
              )}
              <span>{tablePrefs.fullNames ? name : code}<small>{code}USDT</small></span>
            </div>
            <span aria-hidden="true" className="dsh-invest-watchlist-appearance-trend"
              style={{ backgroundImage: sparkDataUri(values, pct > 0, { palette, width: 96, height: 24 }) }} />
            <span><strong style={{ color }}>{formatSigned(pct, undefined, '%')}</strong><small>{formatPrice(price)}</small></span>
          </div>
        );
      })}
    </div>
  );
}

/** 行样式与配色即时预览。密度由宿主保存，其余偏好由表格保存。 */
export function AppearanceSettings(props: AppearanceProps): ReactElement {
  const { t, prefs, settings, tablePrefs, onTablePrefs, hasFunding } = props;
  const loading = prefs.status === 'loading';
  const toggle = (key: Toggle, unavailable?: string): ReactElement => {
    const label = t(`tableSettings.${key}`);
    return (
      <label className="dsh-invest-watchlist-settings-toggle" data-testid={`settings-toggle-${key}`}>
        <span>{label}
          <small data-testid={unavailable ? `settings-note-${key}` : undefined}>
            {unavailable ?? t(`tableSettings.${key}Hint`)}
          </small>
        </span>
        <Switch label={label} checked={tablePrefs[key]} disabled={!!unavailable}
          onChange={(checked) => onTablePrefs({ [key]: checked })} />
      </label>
    );
  };

  return (
    <div className="dsh-invest-watchlist-appearance">
      <div className="dsh-invest-watchlist-settings-heading">
        <h3>{t('tableSettings.appearance')}</h3>
      </div>
      <div className="dsh-invest-watchlist-appearance-groups">
        <section>
          <h4>{t('tableSettings.rows')}<small>{t('tableSettings.sample')}</small></h4>
          <RowPreview {...props} />
          <div className="dsh-invest-watchlist-settings-field">
            <span>{t('tableSettings.density')}</span>
            {loading ? <small role="status" data-testid="settings-density-loading">{t('settings.loading')}</small> : (
              <div className="dsh-invest-watchlist-settings-segment" role="group" aria-label={t('tableSettings.density')}>
                {(['compact', 'comfortable'] as const).map((value) => (
                  <button type="button" key={value} data-testid={`settings-density-${value}`}
                    aria-pressed={prefs.density === value} disabled={!prefs.writable}
                    onClick={() => settings.set('density', value)}>{t(`tableSettings.${value}`)}</button>
                ))}
              </div>
            )}
            {!loading && !prefs.writable && (
              <small data-testid="settings-density-note">{t('tableSettings.densityUnavailable')}</small>
            )}
          </div>
          <div className="dsh-invest-watchlist-settings-field">
            <span>{t('tableSettings.coinLogos')}</span>
            <div className="dsh-invest-watchlist-settings-segment" role="group" aria-label={t('tableSettings.coinLogos')}>
              {ICON_STYLES.map((value) => (
                <button type="button" key={value} data-testid={`settings-icon-${value}`}
                  aria-pressed={tablePrefs.iconStyle === value}
                  onClick={() => onTablePrefs({ iconStyle: value })}>{t(`tableSettings.${value}`)}</button>
              ))}
            </div>
          </div>
          {toggle('fullNames')}
        </section>
        <section>
          <h4>{t('tableSettings.colour')}</h4>
          {toggle('colorBySign')}
          {toggle('colorStrength', tablePrefs.colorBySign ? undefined : t('tableSettings.colorStrengthNeedsSign'))}
          {toggle('candleColors')}
          {toggle('redNegativeFunding', hasFunding ? undefined : t('tableSettings.redNegativeFundingUnavailable'))}
        </section>
        <section>
          <h4>{t('tableSettings.belowTable')}</h4>
          {toggle('summaryRow')}
          {toggle('symbolPanel')}
        </section>
      </div>
    </div>
  );
}
