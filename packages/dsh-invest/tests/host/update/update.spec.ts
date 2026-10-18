/**
 * 检查更新:版本比较与 GitHub 的两条读取路径。
 *
 * 断言的重点是**失败也是数据**:网络错误、非 2xx、响应缺字段都必须折成 `ok:false`
 * 加一句人话,而不是 reject —— 设置对话框把这句话画在按钮旁边。
 * @module tests/host/update
 */

import { describe, expect, it } from 'vitest';
import type { FetchJson } from '../../../src/host/feed/index.ts';
import {
  GITHUB_API,
  checkUpdate,
  isNewer,
  versionParts,
} from '../../../src/host/update/index.ts';

/** 一次上游调用的记录。 */
interface Call {
  url: string;
  headers?: Record<string, string>;
}

/** 按 URL 分派的 fetch 替身。 */
function fakeFetchJson(routes: Record<string, { status: number; body: unknown } | Error>): {
  fetchJson: FetchJson;
  calls: Call[];
} {
  const calls: Call[] = [];
  const fetchJson: FetchJson = async (url, init) => {
    calls.push({ url, ...(init?.headers === undefined ? {} : { headers: init.headers }) });
    const route = Object.entries(routes).find(([needle]) => url.includes(needle));
    if (route === undefined) return { status: 404, body: undefined };
    if (route[1] instanceof Error) throw route[1];
    return route[1];
  };
  return { fetchJson, calls };
}

describe('versionParts / isNewer', () => {
  it('去掉 v 前缀,只取连续数字段', () => {
    expect(versionParts('v0.1.0')).toEqual([0, 1, 0]);
    expect(versionParts('1.2.3-beta.4')).toEqual([1, 2, 3]);
    expect(versionParts('garbage')).toEqual([]);
  });

  it('比较时短的版本按 0 补齐', () => {
    expect(isNewer('0.2', '0.1.9')).toBe(true);
    expect(isNewer('0.1.0', '0.1')).toBe(false);
    expect(isNewer('1.0.0', '1.0.0')).toBe(false);
    expect(isNewer('v0.0.9', 'v0.1.0')).toBe(false);
    expect(isNewer('0.1.10', '0.1.9')).toBe(true);
  });

  it('读不出版本时不算更新(不猜)', () => {
    expect(isNewer('latest', '0.1.0')).toBe(false);
    expect(isNewer('', '0.1.0')).toBe(false);
  });
});

describe('checkUpdate', () => {
  it('release 可用 → 用它的 tag 与发布页', async () => {
    const { fetchJson, calls } = fakeFetchJson({
      '/releases/latest': {
        status: 200,
        body: { tag_name: 'v0.2.0', html_url: 'https://github.com/x/releases/v0.2.0' },
      },
    });
    const result = await checkUpdate({ current: '0.1.0', fetchJson, now: () => 42 });
    expect(result).toEqual({
      ok: true,
      current: '0.1.0',
      latest: 'v0.2.0',
      url: 'https://github.com/x/releases/v0.2.0',
      upToDate: false,
      checkedAt: 42,
    });
    expect(calls[0]?.url).toBe(`${GITHUB_API}/repos/LinXueyuanStdio/dsh-invest/releases/latest`);
    // GitHub 对没有 User-Agent 的请求直接 403。
    expect(calls[0]?.headers?.['user-agent']).toBeTruthy();
    expect(calls[0]?.headers?.['accept']).toContain('github');
  });

  it('release 的 tag 与当前版本相同 → upToDate', async () => {
    const { fetchJson } = fakeFetchJson({
      '/releases/latest': { status: 200, body: { tag_name: 'v0.1.0' } },
    });
    const result = await checkUpdate({ current: '0.1.0', fetchJson, now: () => 0 });
    expect(result).toMatchObject({ ok: true, upToDate: true });
    // 没有 html_url 时自己拼发布页。
    expect(result.url).toBe('https://github.com/LinXueyuanStdio/dsh-invest/releases/tag/v0.1.0');
  });

  it('release 404 → 退到 tags,取第一个标签', async () => {
    const { fetchJson, calls } = fakeFetchJson({
      '/tags': { status: 200, body: [{ name: 'v0.3.0' }] },
    });
    const result = await checkUpdate({ current: '0.1.0', fetchJson, now: () => 1 });
    expect(result).toMatchObject({
      ok: true,
      latest: 'v0.3.0',
      upToDate: false,
      url: 'https://github.com/LinXueyuanStdio/dsh-invest/releases/tag/v0.3.0',
    });
    expect(calls.map((call) => call.url)).toEqual([
      `${GITHUB_API}/repos/LinXueyuanStdio/dsh-invest/releases/latest`,
      `${GITHUB_API}/repos/LinXueyuanStdio/dsh-invest/tags`,
    ]);
  });

  it('release 形状不符 → 失败(不把空 tag 当成版本)', async () => {
    const { fetchJson } = fakeFetchJson({
      '/releases/latest': { status: 200, body: { tag_name: '  ' } },
    });
    const result = await checkUpdate({ current: '0.1.0', fetchJson, now: () => 5 });
    expect(result).toMatchObject({ ok: false, current: '0.1.0', checkedAt: 5 });
    expect(result.message).toContain('没有版本标签');
  });

  it('tags 也读不到 → 失败并说明状态码', async () => {
    const { fetchJson } = fakeFetchJson({
      '/tags': { status: 503, body: undefined },
    });
    const result = await checkUpdate({ current: '0.1.0', fetchJson, now: () => 0 });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('HTTP 503');
  });

  it('tags 是空数组 → 失败(还没有任何版本)', async () => {
    const { fetchJson } = fakeFetchJson({ '/tags': { status: 200, body: [] } });
    const result = await checkUpdate({ current: '0.1.0', fetchJson, now: () => 0 });
    expect(result).toMatchObject({ ok: false });
    expect(result.message).toContain('还没有任何版本标签');
  });

  it('tags 的元素没有 name → 失败', async () => {
    const { fetchJson } = fakeFetchJson({ '/tags': { status: 200, body: [{}] } });
    const result = await checkUpdate({ current: '0.1.0', fetchJson, now: () => 0 });
    expect(result.ok).toBe(false);
  });

  it('网络错误 → 一句可读的失败,不 reject', async () => {
    const { fetchJson } = fakeFetchJson({
      '/releases/latest': new Error('ECONNRESET'),
    });
    const result = await checkUpdate({ current: '0.1.0', fetchJson, now: () => 0 });
    expect(result).toMatchObject({ ok: false, current: '0.1.0' });
    expect(result.message).toContain('ECONNRESET');
  });

  it('可覆盖仓库与 API 基址(测试与镜像部署)', async () => {
    const { fetchJson, calls } = fakeFetchJson({
      '/releases/latest': { status: 200, body: { tag_name: 'v9.9.9' } },
    });
    const result = await checkUpdate({
      current: '0.1.0',
      fetchJson,
      repo: 'me/fork',
      api: 'https://ghe.test/api/v3',
      now: () => 0,
    });
    expect(result.url).toBe('https://github.com/me/fork/releases/tag/v9.9.9');
    expect(calls[0]?.url).toBe('https://ghe.test/api/v3/repos/me/fork/releases/latest');
  });
});
