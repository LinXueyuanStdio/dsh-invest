import { setTimeout as sleep } from 'node:timers/promises';

const paged = new Set(['szse:etf-shares', 'tencent:etf-shares', 'tencent:ticks', 'sina:index-constituents']);
const stopCodes = new Set([401, 403, 412, 418, 429]);

/** 验收额外保护。按主机串行，等上次释放后再次检查生产闸门与本轮预算。 */
export function createProbeTransport({ network, hostGate, reject, now = Date.now, wait = sleep, maxBytes = 16 << 20 }) {
  const closed = new Map();
  const tails = new Map();
  const after = new Map();
  return evidence => (url, init) => {
    const host = new URL(url).host;
    evidence.hosts.add(host);
    const work = async () => {
      const signal = init.signal;
      const delay = (after.get(host) ?? 0) - now();
      if (delay > 0) await wait(delay, undefined, { signal });
      signal.throwIfAborted();
      const pages = paged.has(evidence.dataset);
      if (evidence.blocked || closed.has(host) || hostGate.cooling(url) > 0 || evidence.http.length >= (pages ? 55 : 24)) {
        evidence.blocked ??= closed.get(host) ?? 'cooling-or-budget';
        throw reject(evidence.blocked);
      }
      const index = evidence.http.push('pending') - 1;
      after.set(host, now() + (pages ? 550 : 1000));
      try {
        const response = await network(url, init);
        evidence.http[index] = response.status;
        if (stopCodes.has(response.status)) {
          evidence.blocked = 'HTTP ' + response.status;
          closed.set(host, evidence.blocked);
        }
        if (!response.body) return response;
        let size = 0;
        const body = response.body.pipeThrough(new TransformStream({
          transform(chunk, controller) {
            size += chunk.byteLength;
            if (size > maxBytes) {
              evidence.blocked = 'response-too-large';
              controller.error(new Error('本次验收响应超过读取上限'));
            } else controller.enqueue(chunk);
          },
        }));
        return new Response(body, { status: response.status, headers: response.headers });
      } catch (error) {
        evidence.http[index] = error.cause?.code ?? error.name;
        throw error;
      }
    };
    const promise = (tails.get(host) ?? Promise.resolve()).then(work);
    tails.set(host, promise.catch(() => {}));
    return promise;
  };
}
