import { expect, it } from 'vitest';
import { createFetchJson } from '../../../src/host/feed/index.ts';

it('只在调用方要求手动处理跳转时返回 Location', async () => {
  const url = 'https://example.test/data';
  const read = createFetchJson(async (_, init) => ({
    status: 302,
    headers: { get: (key) => key === 'location' && init?.redirect === 'manual' ? '/file' : '/other' },
    json: async () => null,
  }));
  expect(await read(url, { redirect: 'manual' })).toMatchObject({ status: 302, location: '/file' });
  expect(await read(url)).not.toHaveProperty('location');
});
