/**
 * 持仓详情上方的一段价格曲线：左轴标记价，右轴相对首个快照的涨幅，底部叠加会话成交量。
 * @module dsh-invest/client/components/position-price-chart
 */

import type { ReactElement } from 'react';
import { formatMoney } from '../trading-format.ts';
import type { Translate } from '../i18n.ts';
import { ValueHoverChart } from './value-hover-chart.tsx';

export interface PositionPricePoint {
  readonly at: number;
  readonly mark: number;
  readonly volume: number;
}

export function PositionPriceChart({ points, avg, t, locale }: {
  readonly points: readonly PositionPricePoint[];
  readonly avg: number | undefined;
  readonly t: Translate;
  readonly locale: 'zh' | 'en';
}): ReactElement {
  return (
    <ValueHoverChart
      points={points.map((point) => ({ at: point.at, value: point.mark }))}
      volumes={points.map((point) => point.volume)}
      locale={locale}
      labels={{
        loading: t('quoteHover.chart.loading'),
        empty: t('quoteHover.chart.empty'),
        error: t('quoteHover.chart.error'),
      }}
      formatValue={(value) => (value === undefined ? '—' : formatMoney(value, ''))}
      {...(avg === undefined ? {} : { rightReference: avg, rightBase: avg })}
      testId="position-price-chart"
      status={points.length === 0 ? 'empty' : 'ready'}
    />
  );
}
