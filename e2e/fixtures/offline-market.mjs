/**
 * 仅由离线套件的 dsh web 预加载。保留 provider、限流、缓存、选源和 mux，
 * 在最后一跳按东财的原始字段回包。未知外部请求一律拒绝，不回源。
 */
import { appendFileSync } from 'node:fs';
import { Socket } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const local = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  const [options, hostname] = Array.isArray(args[0]) ? args[0] : args;
  const host = typeof options === 'object' ? options.host : hostname;
  if (typeof host === 'string' && !local.has(host)) {
    queueMicrotask(() => this.destroy(new Error('External connection disabled in offline market tests')));
    return this;
  }
  return connect.apply(this, args);
};

const log = join(process.env.DSH_HOME, 'offline-market.jsonl');
let breadthCalls = 0;
function reply(dataset, diff, status = 200) {
  appendFileSync(log, JSON.stringify({ dataset, status, at: Date.now() }) + '\n');
  return Response.json({ data: { total: diff.length, diff } }, { status });
}

const fetchLocal = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (local.has(url.hostname)) return fetchLocal(input, init);
  const fields = url.searchParams.get('fields');
  const secids = url.searchParams.get('secids');
  if (/^(?:\d+\.)?push2\.eastmoney\.com$/u.test(url.hostname)) {
    if (url.pathname === '/api/qt/ulist.np/get') {
      if (secids === '1.000001,0.399001' && fields === 'f12,f104,f105,f106') {
        if (process.env.DSH_E2E_MARKET_OFFLINE === '429' && ++breadthCalls === 1) {
          // 让并发的另外三张卡先完成首读，再对同主机触发真实退避。
          await delay(2500);
          return reply('breadth', [], 429);
        }
        return reply('breadth', [
          { f12: '000001', f104: 1170, f105: 940, f106: 38 },
          { f12: '399001', f104: 1501, f105: 1200, f106: 47 },
        ]);
      }
      if (secids === '1.000001,0.399001,0.399006,1.000680') {
        return reply('indices', ['000001', '399001', '399006', '000680'].map((f12, i) => ({
          f12, f2: 3200 + i, f3: 1, f4: 32, f6: 67890000, f15: 3250, f16: 3100,
          f17: 3180, f18: 3168 + i, f124: Math.floor(Date.now() / 1000),
        })));
      }
      if (secids === '1.000300,1.000905,1.000852,0.399303') {
        return reply('size', ['000300', '000905', '000852', '399303'].map((f12, i) => ({
          f12, f2: 4100 + i, f3: 1 + i,
        })));
      }
    }
    if (url.pathname === '/api/qt/clist/get' && fields === 'f3') {
      // 一只停牌股不应计入总数，最右档有两只。
      return reply('distribution', [-10, -8, -6, -4, -2, -0.5, 0, 0.5, 2, 4, 6, 8, 10, 11, '-']
        .map(f3 => ({ f3 })));
    }
  }
  return new Response(null, { status: 404 });
};
