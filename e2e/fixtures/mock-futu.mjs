/** 本机 OpenD 替身。只响应握手与港股 5m 历史，仍由宿主连接 WebSocket、解帧并转换时区。 */
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { responseFrame } from '../../integrations/dsh-invest-provider-futu/src/host/frame.ts';
import { Writer, bytesField, fieldsOf, numberField, textOf } from '../../integrations/dsh-invest-provider-futu/src/host/proto.ts';

function reply(cmd, payload) {
  if (cmd === 1001) return new Writer().int(1, 0).finish();
  if (cmd !== 3103) return new Writer().int(1, -1).string(2, '不支持的请求').finish();
  const query = fieldsOf(bytesField(fieldsOf(payload), 1));
  const security = fieldsOf(bytesField(query, 3));
  const code = textOf(bytesField(security, 2));
  if (numberField(security, 1) !== 1 || numberField(query, 2) !== 6 || code !== '700') {
    return new Writer().int(1, -1).string(2, '没有行情权限').finish();
  }
  const data = new Writer();
  for (const [time, close] of [['09:35:00', 301], ['09:40:00', 302]]) {
    data.bytes(2, new Writer().string(1, `2025-03-04 ${time}`)
      .double(3, 303).double(4, 300).double(5, 299).double(6, close).int(8, 100).finish());
  }
  return new Writer().int(1, 0).bytes(4, data.finish()).finish();
}

export async function startMockFutu() {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  server.on('connection', (socket) => {
    socket.on('error', () => socket.terminate());
    socket.on('message', (bytes) => {
      try {
        const cmd = bytes.readUInt32BE(8);
        socket.send(responseFrame({ cmd, body: reply(cmd, bytes.subarray(20)) }));
      } catch {
        socket.close(1002, 'invalid OpenD request');
      }
    });
  });
  await once(server, 'listening');
  return {
    url: `ws://127.0.0.1:${server.address().port}`,
    async close() {
      for (const client of server.clients) client.terminate();
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    },
  };
}
