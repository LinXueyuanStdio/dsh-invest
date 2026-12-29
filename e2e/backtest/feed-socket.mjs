import http from 'node:http';
import https from 'node:https';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../packages/dsh-invest/package.json', import.meta.url));
const upstream = require('ws');
const WebSocketServer = upstream.WebSocketServer;
const market = new WebSocketServer({ host: '127.0.0.1', port: 0 });
await new Promise((resolve, reject) => market.once('listening', resolve).once('error', reject));
market._server.unref();
market.on('connection', (socket, request) => {
  const streams = new Set(new URL(request.url,'http://localhost').searchParams.get('streams')?.split('/'));
  socket.on('message', raw => {
    const {method, params, id: requestId} = JSON.parse(raw);
    for (const stream of params ?? []) {
      if (method === 'SUBSCRIBE') streams.add(stream);
      if (method === 'UNSUBSCRIBE') streams.delete(stream);
    }
    socket.send(JSON.stringify({result:null,id:requestId}));
  });
  const lastBar = new Map();
  const timer = setInterval(() => {
    for (const stream of streams) {
      const symbol = stream.split('@')[0].toUpperCase();
      const price = symbol === 'BTCUSDT' ? 60000 : symbol === 'TRUTHUSDT' ? 0.008492 : 1.25;
      const now = Date.now();
      if (stream.endsWith('@kline_1m')) {
        const time = Math.floor(now / 60000) * 60000 - 60000;
        if (lastBar.get(stream) === time) continue;
        lastBar.set(stream, time);
        for (const [offset, closed] of [[0, false], [0, true], [60000, false], [60000, false]]) {
          // The second, illiquid instrument has not traded since the boundary.
          if (offset && symbol === 'TRUTHUSDT') continue;
          const start = time + offset;
          const data = {e:'kline', s:symbol, E:now, k:{s:symbol, t:start, T:start+59999, i:'1m', x:closed,
            o:price,h:price,l:price,c:price,v:'500',q:'601',n:10,V:'150',Q:'160'}};
          socket.send(JSON.stringify({stream,data}));
        }
        continue;
      }
      const data = stream.includes('@depth') ?
        {e:'depthUpdate',s:symbol,E:now,T:now,u:now,b:[[String(price-0.000001),'1000000']],a:[[String(price),'1000000']]} :
        {e:'aggTrade',s:symbol,E:now,T:now,a:now,p:String(price),q:'1',m:false};
      socket.send(JSON.stringify({stream,data}));
    }
  },100);
  socket.on('close', () => clearInterval(timer));
});

const request = https.request;
https.request = function (options, ...rest) {
  if (options.host !== 'fstream.binance.com' || !/^\/(market|public)\/stream\?streams=/.test(options.path)) {
    return request.call(this, options, ...rest);
  }
  return http.request({ host: '127.0.0.1', port: market.address().port, path: options.path,
    headers: options.headers, method: options.method, agent: false }, ...rest);
};
