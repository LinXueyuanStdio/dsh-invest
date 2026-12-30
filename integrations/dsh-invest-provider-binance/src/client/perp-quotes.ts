/** Binance 永续下单用的行情。按源时间失效，回放和重连都不能给旧帧续期。 */
import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import {
  useOrderBookFeed, type TicketFundingRate, type TicketMarkPrice, type TicketTicker, type TicketUiProps,
} from 'dsh-invest-executor-ui';
import { binanceCoinmSymbol } from '../shared/market.ts';
import { PREMIUM_SCENE, premiumData, premiumFactsOf, premiumTickerOf, subscribePremiumData, type InvestDataLike, type PremiumFacts } from './premium-data.ts';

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

// 下单票据只接收本轮实时帧，禁止把 peek 或持久层回放价格带进预览、限价与提交。
function usePremium(symbol: string) {
  const scene = useSyncExternalStore(subscribePremiumData, premiumData, premiumData);
  const [snapshot, setSnapshot] = useState<{ scene: InvestDataLike; symbol: string; facts?: PremiumFacts }>();
  const [attempt, reopen] = useReducer((n: number) => n + 1, 0);
  const retry = useRef<() => void>(reopen);
  const current = snapshot && snapshot.scene === scene && snapshot.symbol === symbol ? snapshot : undefined;

  useEffect(() => {
    setSnapshot(undefined);
    if (!scene || !symbol) return;
    const params = { ticker: symbol };
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let off: (() => void) | undefined;
    const fail = () => {
      if (!active) return;
      clearTimeout(timer);
      setSnapshot({ scene, symbol });
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(fail, 12_000);
    };
    arm();
    try {
      off = scene.subscribe(PREMIUM_SCENE, params, event => {
        if (!active) return;
        const facts = premiumFactsOf(event.data, symbol);
        if (event.stale || event.asOf === undefined || !Number.isFinite(event.asOf) ||
            !facts?.at || !facts.last || facts.last <= 0 || !facts.markPrice || facts.markPrice <= 0) {
          fail();
          return;
        }
        clearTimeout(timer);
        setSnapshot({ scene, symbol, facts: { ...facts, at: Math.min(event.asOf, facts.at) } });
      }, fail, status => {
        if (status === 'down' || status === 'retrying') fail();
      });
      retry.current = () => {
        if (!active) return;
        if (!scene.refresh) return reopen();
        setSnapshot(undefined);
        arm();
        try { scene.refresh(PREMIUM_SCENE, params); } catch { reopen(); }
      };
    } catch { fail(); }
    return () => {
      active = false;
      clearTimeout(timer);
      retry.current = reopen;
      off?.();
    };
  }, [scene, symbol, attempt]);

  return { premium: current?.facts, settled: current !== undefined, retry: () => retry.current() };
}

export function usePerpQuotes(props: TicketUiProps, instrument: string) {
  const venue = props.action.pluginId;
  const market = props.executor.marketType ?? '';
  const symbol = props.form.quantity.inverse ? binanceCoinmSymbol(instrument) : premiumTickerOf(instrument);
  const [ticker, setTicker] = useState<TicketTicker>();
  const [mark, setMark] = useState<TicketMarkPrice>();
  const [funding, setFunding] = useState<TicketFundingRate>();
  const { premium, settled, retry } = usePremium(symbol);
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
    retryPremium: settled && ((!restLastUntil && !liveLast) || (!restMarkUntil && !markUntil)) ? retry : undefined,
    markPrice, markUntil: effectiveMarkUntil, funding: rate,
    changePct: tickerUntil ? ticker?.changePct : undefined,
    book: bookUntil ? book : { levels: [], loading: book.loading }, bookUntil,
  };
}
