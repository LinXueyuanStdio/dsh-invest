import assert from 'node:assert/strict';
import { test } from 'node:test';
import { restriction } from '../../e2e/support/upstream.ts';

test('本地退避、排队、凭据配置和协议错误不能作为上游限制跳过', () => {
  for (const message of [
    'polygon 本地配额已用完', '上游主机正在退避', '东方财富接口正在退避',
    '本地出站限流，排队超时', '缺少 API Key', '未知响应', '上游连接失败(配置错误)', 'HTTP 410 已退役',
  ]) {
    assert.equal(restriction(429, { code: 'rate-limited', message }), undefined);
    assert.equal(restriction(502, { code: 'upstream-error', message }), undefined);
  }
  assert.equal(restriction(200, { code: 'rate-limited', message: 'HTTP 429' }), undefined);
  assert.equal(restriction(502, { code: 'bad-args', message: 'HTTP 503' }), undefined);
});

test('明确区分本次响应与触发冷却的失败，只披露分类', () => {
  const limited = (message) => restriction(429, { code: 'rate-limited', message });
  assert.equal(restriction(502, { code: 'upstream-error', message: '上游连接失败(fetch failed:UND_ERR_SOCKET)' }), 'upstream-error（UND_ERR_SOCKET）');
  assert.equal(limited('FMP 限速(HTTP 429)'), 'rate-limited（HTTP 429）');
  assert.equal(limited('TuShare stock_basic 触发限流：详情'), 'rate-limited（TuShare stock_basic 触发限流）');
  assert.equal(limited('上次同主机请求失败（HTTP 503）。上游主机正在退避'), 'rate-limited（本地退避，前次HTTP 503）');
  assert.equal(restriction(502, { code: 'upstream-error', message: 'HTTP 451 private' }), 'upstream-error（HTTP 451）');
});
