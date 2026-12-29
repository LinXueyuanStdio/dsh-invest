import type { Page } from '@playwright/test';

/** 只为票据交互故事提供连续的新盘口。成交量单位是币，其他订阅原样转发给宿主。 */
export async function streamPerpBook(page: Page, inverse = false): Promise<void> {
  await page.routeWebSocket(/\/dsh-invest\/mux(?:\?|$)/u, ws => {
    const server = ws.connectToServer();
    const levels = (start: number, step: number) => Array.from({ length: 12 }, (_, index) => {
      const price = start + step * index;
      return { price, volume: ((index + 1) * 100) / price };
    });
    const subscriptions = new Map<string, number>();
    const publish = () => {
      for (const [id, previous] of subscriptions) {
        const asOf = Date.now();
        const payload = { bids: levels(49999, -1), asks: levels(50000, 1), asOf };
        const seq = previous + 1;
        ws.send(JSON.stringify({ ch: 'frame', id, seq, payload, asOf }));
        subscriptions.set(id, seq);
      }
    };
    const timer = setInterval(publish, 1500);
    ws.onClose(() => {
      clearInterval(timer);
      server.close();
    });
    ws.onMessage(message => {
      const frame = JSON.parse(message.toString());
      const symbols = inverse ? ['BTC/USD:BTC'] : ['BTCUSDT', 'BTC/USDT:USDT', 'BTC/USDT'];
      if (frame.ch === 'sub' && frame.kind === 'orderbook' && frame.key.venue === 'binance'
        && frame.key.family === 'perp' && frame.key.contract?.margin === (inverse ? 'inverse' : 'linear')
        && symbols.includes(frame.key.symbol)) {
        ws.send(JSON.stringify({ ch: 'ack', id: frame.id, mode: 'stream' }));
        subscriptions.set(frame.id, 0);
        publish();
      } else if (frame.ch !== 'unsub' || !subscriptions.delete(frame.id)) {
        server.send(message);
      }
    });
  });
}
