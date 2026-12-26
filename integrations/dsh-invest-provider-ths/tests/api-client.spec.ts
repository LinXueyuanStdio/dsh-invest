import { expect, it, vi } from 'vitest';
import { KEY_REF, ThsClient } from '../src/host/api-client.ts';

const path = '/api/meta/tickers/search';
const ok = { status: 200, body: { code: 0, data: { item: [] } } };

it('resolves keys at read time, scopes credentials and refuses redirects', async () => {
  const fetchJson = vi.fn(async () => ok);
  const set = vi.fn(async () => {});
  const client = new ThsClient(() => ({ set, resolve: async (_, root) => root ? { value: root } : undefined }), () => undefined);
  await expect(client.get({ fetchJson }, path, {})).rejects.toMatchObject({ code: 'unconfigured' });
  expect(fetchJson).not.toHaveBeenCalled();
  const config = client.config('plugin');
  await config.write({ apiKey: ' new ' });
  await config.write({ apiKey: '' });
  expect(set.mock.calls).toEqual([[KEY_REF, 'new']]);
  await client.get({ fetchJson }, path, { q: 'a&b' }, { workspace: 'workspace-key' });
  expect(fetchJson).toHaveBeenCalledWith('https://fuyao.aicubes.cn/api/meta/tickers/search?q=a%26b',
    { headers: { 'X-api-key': 'workspace-key' }, method: 'GET', redirect: 'manual' });
  await expect(client.get({ fetchJson }, '//another.com', {}, { workspace: 'x' })).rejects.toMatchObject({ code: 'bad-args' });
});

it.each([[302, 0, 'upstream-error'], [200, 2003, 'unconfigured'], [403, 2004, 'not-covered'],
  [200, 1003, 'bad-args'], [200, 3002, 'upstream-error'], [500, 0, 'upstream-error']] as const)(
  'checks HTTP %i and business code %i', async (status, code, expected) => {
    const client = new ThsClient(() => undefined, () => 'key');
    await expect(client.get({ fetchJson: async () => ({ status, body: { code, data: {} } }) }, path, {}))
      .rejects.toMatchObject({ code: expected });
  },
);

it.each(['daily_limited', 'rate_limited'])('isolates %s by key and resumes after expiry', async (message) => {
  let now = Date.parse('2026-12-01T15:59:50Z');
  const client = new ThsClient(() => undefined, () => 'first', () => now);
  const fetchJson = vi.fn().mockResolvedValueOnce({ status: 429, body: { code: 4001, message } }).mockResolvedValue(ok);
  await expect(client.get({ fetchJson }, path, {})).rejects.toMatchObject({ code: 'rate-limited' });
  now += message === 'daily_limited' ? 9999 : 999;
  await expect(client.get({ fetchJson }, path, {})).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledTimes(1);
  await client.get({ fetchJson }, path, {}, { credentials: { [KEY_REF]: 'second' } });
  now++;
  expect(await client.get({ fetchJson }, path, {})).toEqual({ item: [] });
});

it('distinguishes a service failure in HTTP 200 from an invalid envelope without exposing upstream text', async () => {
  const client = new ThsClient(() => undefined, () => 'private-key');
  const fetchJson = vi.fn(async () => ({
    status: 200, body: { code: 5003, message: 'private-key', data: null },
  }));
  const result = client.get({ fetchJson }, '/api/hk-share/ipo/calendar-list', { status: 'awaiting_listing' });
  await expect(result).rejects.toMatchObject({ code: 'upstream-error', message: expect.stringContaining('5003') });
  await expect(result).rejects.not.toThrow('private-key');
  expect(fetchJson).toHaveBeenCalledTimes(1);
});
