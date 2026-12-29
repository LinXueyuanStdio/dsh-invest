/** Binance 永续下单用的行情。按源时间失效，回放和重连都不能给旧帧续期。 */
import { useEffect, useReducer, useRef, useState } from 'react';
import {
  useOrderBookFeed, type TicketFundingRate, type TicketMarkPrice, type TicketTicker, type TicketUiProps,
} from 'dsh-invest-executor-ui';
import { binanceCoinmSymbol } from '../shared/market.ts';
import { PREMIUM_SCENE, premiumData, premiumFactsOf, premiumTickerOf, subscribePremiumData, type PremiumFacts } from './premium-data.ts';

// REST 每 2 秒轮询，最多容忍三个周期。无源时间的通用报价不能证明是实时的。
const MAX_AGE_MS = 6_000;

function deadline(at: number | undefined, now: number): number {
  if (at === undefined || !Number.isFinite(at) || Math.abs(now - at) >= MAX_AGE_MS) return 0;
  return at + MAX_AGE_MS;
}

/** 没有下一帧时也要主动撤下行情；后台标签页恢复时立即复核。 */
export function useQuoteExpiry(until: number): void {
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!Number.isFinite(until) || until <= 0) return;
    const timer = setTimeout(refresh, Math.max(0, until - Date.now()));
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [until, revision]);
}

function currentFunding(rate: TicketFundingRate | undefined, now: number): TicketFundingRate | undefined {
  return rate && (rate.nextFundingTime === undefined || rate.nextFundingTime > now) ? rate : undefined;
}

export function usePerpQuotes(props: TicketUiProps, instrument: string) {
  const venue = props.action.pluginId;
  const market = props.executor.marketType ?? '';
  const symbol = props.form.quantity.inverse ? binanceCoinmSymbol(instrument) : premiumTickerOf(instrument);
  const [ticker, setTicker] = useState<TicketTicker>();
  const [mark, setMark] = useState<TicketMarkPrice>();
  const [funding, setFunding] = useState<TicketFundingRate>();
  const [premium, setPremium] = useState<PremiumFacts>();
  const [scene, setScene] = useState(premiumData);
  const feeds = useRef(props);
  useEffect(() => { feeds.current = props; }, [props]);
  useEffect(() => {
    setTicker(undefined);
    setMark(undefined);
    setFunding(undefined);
    if (!instrument || !market) return;
    let active = true;
    const offTicker = feeds.current.subscribeTicker?.(venue, instrument, market, tick => {
      if (active && deadline(tick.timestamp, Date.now())) setTicker(tick);
    });
    const offMark = feeds.current.subscribeMarkPrice?.(venue, instrument, market, price => {
      if (active && deadline(price.timestamp, Date.now())) setMark(price);
    });
    const offFunding = feeds.current.subscribeFundingRate?.(venue, instrument, market, rate => {
      if (active && deadline(rate.timestamp, Date.now())) setFunding(rate);
    });
    return () => {
      active = false;
      offTicker?.();
      offMark?.();
      offFunding?.();
    };
  }, [venue, market, instrument]);

  useEffect(() => subscribePremiumData(() => setScene(premiumData())), []);
  useEffect(() => {
    setPremium(undefined);
    if (!scene || !symbol) return;
    let active = true;
    try {
      const off = scene.subscribe(PREMIUM_SCENE, { ticker: symbol }, event => {
        if (!active) return;
        const data = event.stale ? undefined : premiumFactsOf(event.data);
        if (!data || event.asOf === undefined) {
          setPremium(undefined);
          return;
        }
        setPremium({ ...data, at: Math.min(event.asOf, data.at ?? event.asOf) });
      }, () => { if (active) setPremium(undefined); });
      return () => { active = false; off(); };
    } catch {
      return;
    }
  }, [scene, symbol]);

  const book = useOrderBookFeed({
    venue, instrument, market, book: props.book, loadBook: props.loadBook, subscribeBook: props.subscribeBook,
  });
  const now = Date.now();
  const bookUntil = deadline(book.levels[0]?.timestamp, now);
  const tickerUntil = deadline(ticker?.timestamp, now);
  const markUntil = deadline(mark?.timestamp, now);
  const fundingUntil = deadline(funding?.timestamp, now);
  const restUntil = deadline(premium?.at, now);
  const restLastUntil = premium?.last === undefined ? 0 : Math.min(restUntil, deadline(premium.lastTime ?? premium.at, now));
  const restMarkUntil = Math.min(restUntil, deadline(premium?.markTime ?? premium?.at, now));

  const liveLast = tickerUntil > 0 && ticker?.last !== undefined;
  const last = liveLast ? ticker.last : restLastUntil ? premium?.last : undefined;
  const lastUntil = liveLast ? tickerUntil : restLastUntil;
  const markPrice = markUntil ? mark?.markPrice : restMarkUntil ? premium?.markPrice : undefined;
  const effectiveMarkUntil = markUntil || restMarkUntil;
  const rate = currentFunding(fundingUntil ? funding : undefined, now)
    ?? currentFunding(restMarkUntil && premium?.fundingRate !== undefined
      ? { fundingRate: premium.fundingRate, nextFundingTime: premium.nextFundingTime } : undefined, now);

  const nextExpiry = Math.min(...[bookUntil, tickerUntil, markUntil, fundingUntil, restLastUntil, restMarkUntil,
    rate?.nextFundingTime ?? 0].filter(time => time > now));
  useQuoteExpiry(nextExpiry);

  const [lastTone, setLastTone] = useState<'up' | 'down' | 'flat'>('flat');
  const previousLast = useRef<number | undefined>(undefined);
  useEffect(() => {
    const previous = previousLast.current;
    previousLast.current = last;
    if (last === undefined || previous === undefined) setLastTone('flat');
    else if (previous !== last) setLastTone(last > previous ? 'up' : 'down');
  }, [last]);

  return {
    last, lastUntil, lastTone, lastFromRest: !liveLast, restLastUntil,
    markPrice, markUntil: effectiveMarkUntil, funding: rate,
    changePct: tickerUntil ? ticker?.changePct : undefined,
    book: bookUntil ? book : { levels: [], loading: book.loading }, bookUntil,
  };
}
