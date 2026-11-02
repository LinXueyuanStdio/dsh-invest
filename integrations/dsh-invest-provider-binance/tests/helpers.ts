import type { FetchJson } from 'dsh-invest';

/** 按 `URL.pathname` 查表的假出站面;`urls` 留下每次请求的完整 URL 供断言。 */
export type FakeHttp = FetchJson & { readonly urls: string[] };

/**
 * 造一个假 `FetchJson`。
 *
 * 只按 path 匹配:query 是驱动自己拼的,断言留在用例里,不参与路由 —— 否则每个
 * 翻页用例都得为 startTime 写一份新表。
 *
 * `statuses` 按 path 覆盖状态码,缺省仍是 200:非 2xx 用例必须能造出真状态码,
 * 否则「429 被当成空页」这类缺陷在测试里根本看不见。
 */
export function fakeHttp(
  routes: Readonly<Record<string, unknown>>,
  statuses: Readonly<Record<string, number>> = {},
): FakeHttp {
  const urls: string[] = [];
  const http = async (url: string) => {
    urls.push(url);
    const path = new URL(url).pathname;
    if (!(path in routes)) throw new Error(`fakeHttp: 没有为 ${path} 配置响应`);
    return { status: statuses[path] ?? 200, body: routes[path] };
  };
  return Object.assign(http, { urls }) as FakeHttp;
}
