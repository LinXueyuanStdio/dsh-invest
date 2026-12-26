/** 详情的右栏（窄屏时在图下）复用 Vela 预测面板，切结果同步整页标的。 */
import { useEffect, useRef } from 'react';
import { velaSymbolOf } from '../../../shared/invest/identity.ts';
import { mountPredictionPanel, PREDICTION_PANEL_TITLE } from '../../chart/prediction-panel.ts';
import type { InstrumentDetailController, InstrumentDetailTarget } from '../types.ts';

export function DetailPredictionPanel({ controller, target, locale }: {
  controller: InstrumentDetailController;
  target: InstrumentDetailTarget;
  locale: 'zh' | 'en';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { venue, ticker, predictionRows } = target;
  useEffect(() => {
    if (!ref.current || !venue) return;
    const instrument = { venue, ticker, market: 'prediction', assetClass: 'prediction' } as const;
    return mountPredictionPanel(ref.current, {
      symbol: velaSymbolOf(instrument),
      instrument,
      locale,
      ...(predictionRows === undefined ? {} : { rows: predictionRows }),
      get timeframe() { return controller.getChartPort()?.getTimeframe() ?? '60'; },
      selectOutcome(question, outcome) {
        const timeframe = controller.getChartPort()?.getTimeframe();
        controller.setTarget({
          ...instrument, ticker: outcome.ticker, name: `${question} · ${outcome.label}`,
          ...(timeframe === undefined ? {} : { predictionTimeframe: timeframe }),
          ...(predictionRows === undefined ? {} : { predictionRows }),
        });
        if (outcome.price !== undefined) controller.setQuoteHint({ price: outcome.price });
      },
    });
  }, [controller, venue, ticker, locale, predictionRows]);
  return (
    <details className="dsh-invest-detail-prediction" open>
      <summary data-testid="prediction-panel-toggle">{PREDICTION_PANEL_TITLE[locale]}</summary>
      <div ref={ref} />
    </details>
  );
}
