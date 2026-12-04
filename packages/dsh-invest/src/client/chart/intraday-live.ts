/**
 * 分时的展示订阅：服务端 1m bars + ticker 最新价。
 *
 * 客户端只接收、不聚合、不落盘；bars 由宿主 watch 落盘，ticker 只更新头部。
 *
 * @module dsh-invest/client/chart/intraday-live
 */

import { marketOfKey } from '../../shared/invest/identity.ts';
import type { StreamTicker } from '../../shared/invest/stream.ts';
import type { IntradaySubject } from '../../shared/invest/intraday.ts';
import type { FeedBar } from '../../host/feed/index.ts';
import { sharedMarketStream } from './market-stream.ts';
import type { SeriesErrorHandler } from '../stream-types.ts';

/** subject → 订阅要的 family/contract（市场键推，不解析 instrument 串）。 */
function marketOf(subject: IntradaySubject): { family?: string; contract?: unknown } {
  if (subject.market === undefined || subject.market.trim() === '') {
    return {
      ...(subject.family === undefined ? {} : { family: subject.family }),
      ...(subject.contract === undefined ? {} : { contract: subject.contract }),
    };
  }
  const identity = marketOfKey(subject.market);
  return {
    family: identity?.family ?? subject.family,
    ...(identity?.contract ?? subject.contract) === undefined
      ? {}
      : { contract: identity?.contract ?? subject.contract },
  } as { family?: string; contract?: unknown };
}

/** 订阅服务端 1m bar（展示）。 */
export function subscribeBars(
  subject: IntradaySubject,
  onBar: (bar: FeedBar) => void,
  onError?: SeriesErrorHandler,
): () => void {
  const market = marketOf(subject);
  return sharedMarketStream().subscribe(
    {
      venue: subject.venue,
      ticker: subject.ticker,
      timeframe: '1',
      ...(subject.session === undefined ? {} : { session: subject.session }),
      ...(market.family === undefined ? {} : { family: market.family as never }),
      ...(market.contract === undefined ? {} : { contract: market.contract as never }),
    },
    (bar) => onBar(bar as FeedBar),
    onError,
  );
}

/** 订阅最新价（只更新头部/价格标签）。 */
export function subscribeTicker(
  subject: IntradaySubject,
  onTicker: (ticker: StreamTicker) => void,
  onError?: SeriesErrorHandler,
): () => void {
  const market = marketOf(subject);
  return sharedMarketStream().subscribeTicker(
    {
      venue: subject.venue,
      ticker: subject.ticker,
      ...(subject.session === undefined ? {} : { session: subject.session }),
      ...(market.family === undefined ? {} : { family: market.family as never }),
      ...(market.contract === undefined ? {} : { contract: market.contract as never }),
    },
    onTicker,
    onError,
  );
}
