import assert from 'node:assert/strict';
import { test } from 'node:test';
import { restriction } from '../../e2e/support/upstream.ts';
import { createAvailability } from '../../e2e/support/availability.ts';

test('未声明依赖不探测，同服务并发复用，现货和合约独立，失败缓存到期再探测', async () => {
  let now = 0;
  const calls = [];
  const check = createAvailability(async service => {
    calls.push(service);
    if (service === 'linearData' && now === 0) return 451;
    return service === 'spotStream' ? 101 : 200;
  }, () => now);
  assert.deepEqual(calls, []);
  const results = await Promise.all([check('linearData'), check('linearData'), check('spotData'), check('spotStream')]);
  assert.match(results[0], /fapi\.binance\.com.*451/);
  assert.deepEqual(results.slice(1), [results[0], undefined, undefined]);
  assert.deepEqual(calls, ['linearData', 'spotData', 'spotStream']);
  now += 60_001;
  assert.equal(await check('linearData'), undefined);
});

test('网络错误复查一次，恢复则继续；明确失败只暴露分类', async () => {
  let attempts = 0;
  const check = createAvailability(async service => {
    if (++attempts === 2 && service === 'spotData') return 200;
    throw new TypeError('fetch failed', { cause: Object.assign(new Error('private'), { code: 'ETIMEDOUT' }) });
  });
  assert.equal(await check('spotData'), undefined);
  assert.equal(await check('linearBook'), 'linearBook (fstream.binance.com) ETIMEDOUT ×2');
  assert.equal(attempts, 4);
});

test('错误路径、协议异常、未知异常和 TLS 校验失败不能归为远程不可用', async () => {
  for (const status of [200, 301, 400, 401, 404, 410]) {
    await assert.rejects(createAvailability(async () => status)('inverseBook'), /HTTP/);
  }
  for (const error of [new SyntaxError('invalid JSON'), new Error('unknown'), Object.assign(new Error(), { code: 'CERT_HAS_EXPIRED' })]) {
    await assert.rejects(createAvailability(async () => { throw error; })('spotArchive'), error);
  }
});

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
  // provider 自己的超时文案与「fetch failed」包装也算;但「连接失败」仍不足以区分配置错误。
  assert.equal(restriction(502, { code: 'upstream-error', message: 'finnhub 取标的列表失败:Finnhub 静态文件请求超时。' }), 'upstream-error（请求超时）');
  assert.equal(restriction(502, { code: 'upstream-error', message: '上游连接失败(fetch failed)' }), 'upstream-error（fetch failed）');
  assert.equal(limited('FMP 限速(HTTP 429)'), 'rate-limited（HTTP 429）');
  assert.equal(limited('TuShare stock_basic 触发限流：详情'), 'rate-limited（TuShare stock_basic 触发限流）');
  assert.equal(limited('上次同主机请求失败（HTTP 503）。上游主机正在退避'), 'rate-limited（本地退避，前次HTTP 503）');
  assert.equal(restriction(502, { code: 'upstream-error', message: 'HTTP 451 private' }), 'upstream-error（HTTP 451）');
});
