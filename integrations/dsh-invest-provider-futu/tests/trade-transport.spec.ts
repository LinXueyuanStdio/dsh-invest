import { expect, it } from 'vitest';
import { createFutuClient } from '../src/host/client.ts';
import { responseFrame } from '../src/host/frame.ts';
import { Writer } from '../src/host/proto.ts';
import { fakeOpenD } from './fake-opend.ts';

it('交易请求在响应前先分发推送，按 cmd 匹配响应，PacketID serial 单调且 connID 来自 InitConnect', async () => {
  const server = fakeOpenD({
    connId: 55n,
    onSend(cmd, _fields, socket) {
      if (cmd === 2201) {
        // 推送先到，而且响应也是晚一拍才到。
        socket.push(responseFrame({ cmd: 2208, body: new Writer().int(1, 0).finish() }));
        socket.push(responseFrame({ cmd, body: new Writer().int(1, 0).finish() }));
      } else if (cmd === 2001) {
        socket.push(responseFrame({ cmd, body: new Writer().int(1, 0).finish() }));
      }
    },
  });
  const client = createFutuClient({ openWebSocket: server.opener });
  const pushed: number[] = [];
  try {
    await client.ready();
    expect(client.connectionId()).toBe(55n);
    expect(client.nextPacketId()).toEqual({ connId: 55n, serialNo: 1 });
    const off = client.onPush((frame) => { pushed.push(frame.cmd); });
    await client.request(2201, new Writer().int(1, 0).finish());
    expect(pushed).toEqual([2208]);
    await client.request(2001, new Writer().int(1, 0).finish());
    expect(client.nextPacketId()).toEqual({ connId: 55n, serialNo: 2 });
    off();
  } finally {
    client.close();
  }
});
