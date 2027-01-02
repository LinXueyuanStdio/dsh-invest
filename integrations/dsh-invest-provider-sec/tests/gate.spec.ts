import { expect, it, vi } from 'vitest';
import { createSecGate } from '../src/host/gate.ts';

it('同一秒内两个 SEC 主机共享 10 次出站且不积压，超过一秒仍限制并发', async () => {
  let now = 0;
  const gate = createSecGate(() => now);
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const send = vi.fn(async () => {
    await hold;
    return { status: 200, body: {} };
  });
  const read = (i: number) => gate(send)(i % 2 ? 'https://www.sec.gov/' : 'https://data.sec.gov/');
  const requests = Array.from({ length: 10 }, (_, i) => read(i));
  await expect(read(10)).resolves.toMatchObject({ status: 429 });
  now = 1000;
  await expect(read(11)).resolves.toMatchObject({ status: 429 });
  expect(send).toHaveBeenCalledTimes(10);
  release();
  await Promise.all(requests);
  await expect(read(12)).resolves.toMatchObject({ status: 200 });
  const cancelled = AbortSignal.abort();
  await expect(gate(send, cancelled)('https://www.sec.gov/')).rejects.toMatchObject({ name: 'AbortError' });
  expect(send).toHaveBeenCalledTimes(11);
});

it('快速完成的请求也计入滑窗，窗口满后到期恢复', async () => {
  let now = 0;
  const send = vi.fn(async () => ({ status: 200, body: {} }));
  const read = createSecGate(() => now)(send);
  for (let n = 0; n < 10; n++) await read('https://www.sec.gov/');
  now = 999;
  expect((await read('https://data.sec.gov/')).status).toBe(429);
  expect(send).toHaveBeenCalledTimes(10);
  now = 1000;
  expect((await read('https://data.sec.gov/')).status).toBe(200);
});
