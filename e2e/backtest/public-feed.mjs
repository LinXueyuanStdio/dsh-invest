import './feed-socket.mjs';
// Only replace upstream public HTTP responses in the isolated DSH child. No account or order mocks.
const upstream = globalThis.fetch;
// 旅程只重放与 feed-socket 配对的合约行情和模拟盘读取的现货交易规则。
const journey = new URL(import.meta.url).searchParams.has('journey');
const publicPaths = new Set(['exchangeInfo', 'time', 'fundingInfo', 'fundingRate', 'premiumIndex', 'depth', 'ticker/price', 'klines']);
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? input.href);
  if (journey) {
    const spotRules = url.origin === 'https://api.binance.com' && url.pathname === '/api/v3/exchangeInfo';
    const futuresData = url.origin === 'https://fapi.binance.com' && url.pathname.startsWith('/fapi/v1/')
      && publicPaths.has(url.pathname.slice('/fapi/v1/'.length));
    if ((!spotRules && !futuresData) || (init?.method ?? input.method ?? 'GET') !== 'GET'
      || (url.searchParams.has('symbol') && url.searchParams.get('symbol') !== 'BTCUSDT')) return upstream(input, init);
  }
  if (['localhost','127.0.0.1','[::1]'].includes(url.hostname)) return upstream(input, init);
  if (!url.hostname.endsWith('.binance.com') || (init?.method ?? 'GET') !== 'GET') throw Error('offline paper fixture');
  const symbol = url.searchParams.get('symbol') ?? 'BTCUSDT';
  const price = symbol === 'BTCUSDT' ? '60000' : symbol === 'TRUTHUSDT' ? '0.008492' : '1.25';
  const filters = [{filterType:'LOT_SIZE',minQty:'0.001',stepSize:'0.001'},
    {filterType:'MARKET_LOT_SIZE',minQty:'0.001',stepSize:'0.001'},
    {filterType:'PRICE_FILTER',tickSize:'0.0001'}, {filterType:'MIN_NOTIONAL',notional:'5'}];
  if (url.pathname.endsWith('/exchangeInfo')) return Response.json({symbols: ['BTCUSDT','BEATUSDT','TRUTHUSDT'].map(symbol=>({
    symbol, status:'TRADING', contractType:'PERPETUAL', baseAsset:symbol.slice(0,-4), quoteAsset:'USDT', marginAsset:'USDT', filters,
  }))});
  if (url.pathname.endsWith('/time')) return Response.json({serverTime: Date.now()});
  if (url.pathname.endsWith('/fundingInfo')) return Response.json([{symbol, fundingIntervalHours: 8}]);
  if (url.pathname.endsWith('/fundingRate') && !url.searchParams.has('startTime')) {
    return Response.json([{symbol, fundingTime: Date.now(), fundingRate: '-0.0001'}]);
  }
  if (url.pathname.endsWith('/premiumIndex')) {
    const mark = {symbol, markPrice:price, time: Date.now()};
    return Response.json(url.searchParams.has('symbol') ? mark : [
      mark, { symbol: 'BEATUSDT', markPrice: '1.25', time: mark.time },
      { symbol: 'TRUTHUSDT', markPrice: '0.008492', time: mark.time },
    ]);
  }
  if (url.pathname.endsWith('/depth')) return Response.json({lastUpdateId: Date.now(), bids:[[price,'10000']], asks:[[price,'10000']]});
  if (url.pathname.endsWith('/ticker/price')) return Response.json({symbol,price});
  if (url.pathname.endsWith('/klines') && url.searchParams.get('interval') === '1m' && url.searchParams.has('startTime') &&
      url.searchParams.has('endTime') && Number(url.searchParams.get('limit')) <= 10) {
    const start = Number(url.searchParams.get('startTime'));
    return Response.json(Array.from({ length: Number(url.searchParams.get('limit')) }, (_, index) => {
      const at = start + index * 60000;
      return [at, price, price, price, price, '500', at + 59999, '600', 10, '0', '0', '0'];
    }));
  }
  if (url.pathname.endsWith('/klines')) return Response.json([[Date.now()-60000,price,price,price,price,'500',Date.now()-1,'600',10,'0','0','0']]);
  return Response.json([]);
};
