import { createServer } from 'node:net';
import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import { createTrafficMeter } from '../../../src/host/feed/meter.ts';
import { createFetchJsonForProxy } from '../../../src/host/feed/index.ts';
import { createTcpOpener, egressPortOf } from '../../../src/host/feed/tcp.ts';

it('TCP 禁止低端口、内网和本机，不为测试替身自动创建网络连接', async () => {
  const open = createTcpOpener();
  for (const address of ['127.0.0.1', '10.0.0.2', '192.168.1.2', '169.254.169.254', '0.0.0.0']) {
    await expect(open(address, 10030)).rejects.toThrow('公网');
  }
  await expect(open('1.1.1.1', 80)).rejects.toThrow('端口');
  expect(egressPortOf(async () => ({ status: 200, body: [] })).openTcp).toBeUndefined();
});

it('TCP 经工作区 CONNECT 代理收发字节，保留代理提前返回的首段', async () => {
  let authority = '';
  const server = createServer(peer => {
    peer.once('data', (request: Buffer) => {
      authority = request.toString().split('\r\n')[0]!;
      peer.write('HTTP/1.1 200 OK\r\n\r\nready');
      peer.once('data', (chunk: Buffer) => peer.end(chunk));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('missing listener');
    const meter = createTrafficMeter();
    const transport = createFetchJsonForProxy({ enabled: true, url: 'http://127.0.0.1:' + address.port }, { meter });
    const socket = await egressPortOf(transport).openTcp!('1.1.1.1', 10030);
    try {
      expect(authority).toBe('CONNECT 1.1.1.1:10030 HTTP/1.1');
      expect(Buffer.from(await socket.receive()).toString()).toBe('ready');
      socket.send(Buffer.from([0, 1, 255]));
      expect([...await socket.receive()]).toEqual([0, 1, 255]);
      await expect(socket.receive()).rejects.toThrow('提前关闭');
    } finally { socket.close(); }
    await vi.waitFor(() => expect(meter.snapshot()).toMatchObject({
      requests: 1, responseBytes: 8, byHost: [{ host: '1.1.1.1:10030' }],
    }));
  } finally { server.close(); }
});
