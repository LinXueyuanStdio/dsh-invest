import { afterEach, expect, it, vi } from 'vitest';
import { BaoClient } from '../src/host/client.ts';
import { fixture } from './fixture.ts';

afterEach(() => { vi.useRealTimers(); });

it('队长有界，等待期间取消直接让位，超时后不再登录', async () => {
  vi.useFakeTimers();
  const client = new BaoClient({ maxQueued: 1, waitMs: 500 });
  const { port, openTcp } = fixture(() => []);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const held = { ...port, async openTcp() { await pending; return openTcp('public-api.baostock.com', 10030); } };
  const first = client.read(held, 'query_stock_basic', ['', '']);
  const controller = new AbortController();
  const second = client.read(port, 'query_stock_basic', ['', ''], controller.signal);
  await vi.advanceTimersByTimeAsync(0);
  expect(openTcp).not.toHaveBeenCalled();
  await expect(client.read(port, 'query_stock_basic', ['', ''])).rejects.toMatchObject({ code: 'rate-limited' });
  controller.abort();
  await expect(second).rejects.toMatchObject({ name: 'AbortError' });
  const refused = expect(client.read(port, 'query_stock_basic', ['', ''])).rejects.toMatchObject({ code: 'rate-limited' });
  await vi.advanceTimersByTimeAsync(500);
  await refused;
  release();
  await first;
  expect(openTcp).toHaveBeenCalledOnce();
});

it('所有分页和登录、退出都计入滚动日额度，恢复时本地拒绝不会延长窗口', async () => {
  vi.useFakeTimers();
  const client = new BaoClient({ dailyLimit: 4 });
  const { port, openTcp, calls } = fixture((_, page) => page === 1 ? Array.from({ length: 2000 }, () => ['x']) : [], false, 'field');
  const request = () => client.read(port, 'query_stock_industry', ['', '']);
  await request();
  expect(calls.map(c => c[0])).toEqual(['login', 'query_stock_industry', 'query_stock_industry', 'logout']);
  await vi.advanceTimersByTimeAsync(86_399_999);
  await expect(request()).rejects.toMatchObject({ code: 'rate-limited' });
  expect(openTcp).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  await request();
  expect(openTcp).toHaveBeenCalledTimes(2);
});

it('额度只够登录与第一页时拒绝部分结果，立即重试也不再登录', async () => {
  const client = new BaoClient({ dailyLimit: 2 });
  const { port, openTcp, calls, close } = fixture(() => Array.from({ length: 2000 }, () => ['x']), false, 'field');
  const read = () => client.read(port, 'query_stock_industry', ['', '']);
  await expect(read()).rejects.toMatchObject({ code: 'rate-limited' });
  await expect(read()).rejects.toMatchObject({ code: 'rate-limited' });
  expect(calls.map(c => c[0])).toEqual(['login', 'query_stock_industry']);
  expect(openTcp).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});

it('中途取消不再翻页，关闭会话且释放队首', async () => {
  const client = new BaoClient();
  const controller = new AbortController();
  const { port, calls } = fixture(() => {
    controller.abort();
    return Array.from({ length: 2000 }, () => ['x']);
  }, false, 'field');
  await expect(client.read(port, 'query_stock_industry', ['', ''], controller.signal))
    .rejects.toMatchObject({ name: 'AbortError' });
  expect(calls).toHaveLength(2);
  await expect(client.read(fixture(() => []).port, 'query_stock_basic', ['', ''])).resolves.toEqual([]);
});

it('共享行情最后一位消费者取消才撤出等待队列', async () => {
  const client = new BaoClient();
  const { port, openTcp } = fixture(() => []);
  const read = (c: AbortController) => client.market(port, 'query_stock_basic', ['', ''], { signal: c.signal });
  const a = new AbortController();
  const b = new AbortController();
  const first = read(a);
  const second = read(b);
  a.abort();
  b.abort();
  await expect(first).rejects.toMatchObject({ name: 'AbortError' });
  await expect(second).rejects.toMatchObject({ name: 'AbortError' });
  expect(openTcp).not.toHaveBeenCalled();
  const c = new AbortController();
  const third = read(c);
  const remaining = read(new AbortController());
  c.abort();
  await expect(third).rejects.toMatchObject({ name: 'AbortError' });
  await expect(remaining).resolves.toEqual([]);
  expect(openTcp).toHaveBeenCalledOnce();
});
