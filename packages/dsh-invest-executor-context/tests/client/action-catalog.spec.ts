/**
 * 动作读面的浏览器客户端：URL 拼装、limit、HTTP/形状错误折成可读结果。
 * @module tests/client/action-catalog
 */
import { describe, expect, test } from 'vitest';
import { fetchActionCatalog, fetchActionTraces, fetchCallStatistics } from '../../src/client/action-catalog.ts';

const catalog = {
  ok: true, apiVersion: 1, generatedAt: 1,
  host: { version: '1', build: 'b' },
  client: { connected: true, paths: ['chart'], path: 'chart' },
  actions: [],
};
const traces = { executorSessionId: 'es 1', ok: true, apiVersion: 1, since: 9, traces: [], total: 0 };

describe('action catalog client', () => {
  test('catalog URL carries the session id only when present', async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => { urls.push(url); return { ok: true, status: 200, json: async () => catalog }; };
    expect(await fetchActionCatalog(fetchImpl, 's 1')).toMatchObject({ ok: true });
    await fetchActionCatalog(fetchImpl, undefined);
    expect(urls[0]).toBe('/dsh-invest/action-catalog?sessionId=s%201');
    expect(urls[1]).toBe('/dsh-invest/action-catalog');
  });

  test('statistics queries carry caller and time range but never pagination', async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => traces };
    };
    const result = await fetchCallStatistics(fetchImpl, 'es 1', { kind: 'strategy', strategySessionId: 's' }, '30m');
    expect(urls).toEqual(['/dsh-invest/action-traces?strategySessionId=s&executorSessionId=es%201&view=stats&range=30m']);
    expect(result.ok).toBe(false);
  });

  test('traces URL carries session and limit; malformed payloads are errors', async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => { urls.push(url); return { ok: true, status: 200, json: async () => traces }; };
    expect(await fetchActionTraces(fetchImpl, 'es 1', { kind: 'agent', agentSessionId: 's1' }, undefined, 25)).toMatchObject({ ok: true });
    expect(await fetchActionTraces(fetchImpl, 'another', { kind: 'all' })).toMatchObject({ ok: false });
    expect(urls[0]).toBe('/dsh-invest/action-traces?sessionId=s1&executorSessionId=es%201&limit=25');
    await fetchActionTraces(fetchImpl, 'es 1', { kind: 'all' }, undefined, 100, { beforeSeq: 80 });
    expect(urls.at(-1)).toBe('/dsh-invest/action-traces?executorSessionId=es%201&limit=100&beforeSeq=80');

    const bad = await fetchActionCatalog(async () => ({ ok: true, status: 200, json: async () => ({ actions: 'x' }) }), undefined);
    expect(bad.ok).toBe(false);
    const http = await fetchActionCatalog(async () => ({ ok: false, status: 503, json: async () => ({}) }), undefined);
    expect(http).toMatchObject({ ok: false, message: expect.stringContaining('503') });
  });
});
