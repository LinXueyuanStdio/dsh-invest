import { useEffect, useState } from 'react';
import type { DownloadsApi, MarketList, MarketView } from '../../downloads-api.ts';

/** 模拟执行器可以只读在线行情。能否补齐以行情湖注册的市场为准。 */
export function usableMarket(market: MarketView | undefined): market is MarketView {
  // 未建索引的市场仍能在提交时从上游解析标的。
  return market !== undefined && market.enabled && market.kinds.length > 0 && market.timeframes.length > 0
    && (market.symbols > 0 || market.symbolsIndexed === false);
}

/** 市场列表读取失败时保留重试入口，不能当成所有市场都不支持下载。 */
export function useDownloadMarkets(api: DownloadsApi) {
  const [list, setList] = useState<MarketList>();
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setList(undefined);
    setError(undefined);
    void api.listMarkets().then((result) => {
      if (!cancelled) setList(result);
    }).catch((caught: unknown) => {
      if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught));
    });
    return () => { cancelled = true; };
  }, [api, revision]);
  return { list, error, retry: () => { setRevision((value) => value + 1); } };
}
