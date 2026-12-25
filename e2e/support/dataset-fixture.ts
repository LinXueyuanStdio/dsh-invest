import type { Page } from '@playwright/test';

/** 只替换命中的 dataset 订阅，其他消息交给真实宿主。 */
export async function routeDataset(
  page: Page,
  lookup: (id: string, params: Record<string, unknown>) => unknown,
): Promise<void> {
  await page.routeWebSocket(/\/dsh-invest\/mux(?:\?|$)/, socket => {
    const server = socket.connectToServer();
    const frames = new Map<string, unknown>();
    let seq = 0;
    socket.onMessage(message => {
      let decoded;
      try { decoded = JSON.parse(message.toString()); } catch { return server.send(message); }
      const { ch, id, kind, key } = decoded;
      if (ch === 'sub' && kind === 'dataset' && typeof key?.dataset === 'string') {
        const payload = lookup(key.dataset, key.params ?? {});
        if (payload !== undefined) {
          frames.set(id, payload);
          socket.send(JSON.stringify({ ch: 'ack', id, mode: 'stream' }));
        }
      }
      if (!frames.has(id)) return server.send(message);
      if (ch === 'unsub') frames.delete(id);
      if (ch === 'sub' || ch === 'refresh') {
        socket.send(JSON.stringify({ ch: 'frame', id, seq: ++seq, payload: frames.get(id), asOf: Date.now() }));
      }
    });
  });
}
