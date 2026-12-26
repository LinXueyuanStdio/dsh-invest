/** 详情的右栏（窄屏时在图下）复用 Vela 预测面板，切结果同步整页标的。 */
import { useEffect, useRef } from 'react';
import { velaSymbolOf } from '../../../shared/invest/identity.ts';
import { mountPredictionPanel } from '../../chart/prediction-panel.ts';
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
      setSymbolWithInstrument(next) {
        const row = predictionRows?.find(item => item.ticker === next.ticker);
        controller.setTarget({
          ...instrument, ticker: next.ticker,
          ...(row?.description ? { name: row.description } : {}),
          ...(predictionRows === undefined ? {} : { predictionRows }),
        });
        if (row?.price !== undefined) controller.setQuoteHint({ price: row.price });
      },
    });
  }, [controller, venue, ticker, locale, predictionRows]);
  return <div ref={ref} />;
}
