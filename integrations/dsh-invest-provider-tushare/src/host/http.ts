/**
 * 唯一的上游调用口：`POST https://api.tushare.pro` + JSON body。
 *
 * 三件事收在这里，避免每个切面各写一份：
 *
 *  1. **Token 每次现解**（`options.token()`）——用户改完 `.env` 或设置页，下一次请求
 *     就生效，不需要重启。Token 只进 body，永不进 URL、永不进错误消息。
 *  2. **业务码判定**：TuShare 的业务错误是 HTTP 200 + `code !== 0`，所以只看状态码
 *     会把「积分不够」当成成功并解析出空表（图上就是空白）。
 *  3. **串行与配额**：订阅、目录和 K 线共用一个有界队列。按 Token 保守合计：
 *     每个 60 秒窗口最多 50 次，请求出队时才扣减。接口权限与日总量仍由上游判定。
 *
 * @module dsh-invest-provider-tushare/host/http
 */

import { createHash } from 'node:crypto';
import type { EgressPort } from 'dsh-invest';
import { API_ORIGIN } from '../shared/descriptor.ts';
import { errorOfApiCode, errorOfStatus, missingTokenError, TushareError } from './errors.ts';
import { isRecord, tableOf, textOf, type TushareTable } from './parse.ts';

/** 一次接口调用。 */
export interface TushareCall {
  /** 上游接口名，例如 `daily` / `stock_basic`。 */
  readonly api: string;
  /** 接口参数（日期 `YYYYMMDD`、`ts_code` 等）。 */
  readonly params?: Readonly<Record<string, string | number>>;
  /** 要哪些列；缺省 = 上游的默认列。 */
  readonly fields?: readonly string[];
  /**
   * 已经解出来的 Token。
   *
   * `history.fetch` 走这一条：它拿得到 `q.credentials`（宿主按工作区注入），
   * 必须优先于全局凭据域。缺省时客户端自己调 `options.token()` 现解一次。
   */
  readonly token?: string;
  readonly signal?: AbortSignal;
}

/** 调用的可注入面。 */
export interface TushareClientOptions {
  /**
   * 兜底的 Token 解析：调用方没有在 `call()` 里带 token 时才用它。
   *
   * 真实调用点（catalog / history / dataset）都自己解一次并随调用带进来 ——
   * 因为它们对「哪一级来源优先」各有别的约束（`history` 还要吃
   * `q.credentials`）。这里留一个钩子是给直接使用客户端的调用方与测试用的。
   */
  readonly token?: () => Promise<string | undefined>;
  /** 源站；测试/镜像可换。 */
  readonly origin?: string;
  readonly now?: () => number;
}

/** 上游客户端的窄面。 */
export interface TushareClient {
  /**
   * 发一次调用。
   * @param port - 宿主唯一出站面。
   * @param call - 接口名、参数与列。
   * @returns 列名与行（空表合法）。
   * @throws {@link TushareError} 限流 / 无权限 / 形状不符。
   */
  call(port: EgressPort, call: TushareCall): Promise<TushareTable>;
}

/** 上游响应的最小形状。 */
interface Envelope {
  readonly code?: unknown;
  readonly msg?: unknown;
  readonly data?: unknown;
}

/**
 * 造一个上游客户端。
 *
 * 每个插件实例一个客户端，队列只保留尚未出站的任务。
 *
 * @param options - Token 解析与源站。
 * @returns 客户端。
 */
export function createTushareClient(options: TushareClientOptions): TushareClient {
  const origin = options.origin ?? API_ORIGIN;
  const now = options.now ?? Date.now;
  const buckets = new Map<string, { starts: number[]; until: number }>();
  const waiting = new Set<() => void>();
  let active = false;

  const once = async (port: EgressPort, call: TushareCall): Promise<TushareTable> => {
    call.signal?.throwIfAborted();
    const token = call.token ?? await options.token?.();
    call.signal?.throwIfAborted();
    if (token === undefined) throw missingTokenError();

    const body = JSON.stringify({
      api_name: call.api,
      token,
      params: call.params ?? {},
      ...(call.fields === undefined ? {} : { fields: call.fields.join(',') }),
    });

    // 清掉已过期的工作区，不保留凭据明文。
    const at = now();
    for (const [key, state] of buckets) {
      if (state.until <= at && state.starts.at(-1)! <= at - 60_000) buckets.delete(key);
    }
    const id = createHash('sha256').update(token).digest('hex');
    const bucket = buckets.get(id) ?? { starts: [], until: 0 };
    while (bucket.starts.length && bucket.starts[0]! <= at - 60_000) bucket.starts.shift();
    if (at < bucket.until || bucket.starts.length >= 50) {
      throw new TushareError('rate-limited', 'TuShare 正在冷却或已达到分钟上限，请稍后再试');
    }
    bucket.starts.push(at);
    buckets.set(id, bucket);
    let response: Awaited<ReturnType<EgressPort['fetchJson']>>;
    try {
      response = await port.fetchJson(origin, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body,
      });
    } catch (error) {
      throw new TushareError(
        'upstream-error',
        `TuShare ${call.api} 请求失败：${(error instanceof Error ? error.message : String(error)).replaceAll(token, '[REDACTED]')}`,
      );
    }
    if (response.status === 429) bucket.until = now() + 60_000;
    if (response.status !== 200) throw errorOfStatus(response.status, call.api);

    if (!isRecord(response.body)) {
      throw new TushareError('upstream-error', `TuShare ${call.api} 的响应不是 JSON 对象`);
    }
    const envelope = response.body as Envelope;
    const code = typeof envelope.code === 'number' ? envelope.code : Number(textOf(envelope.code));
    if (!Number.isFinite(code)) {
      throw new TushareError('upstream-error', `TuShare ${call.api} 的响应缺少 code`);
    }
    if (code !== 0) {
      const error = errorOfApiCode(code, (textOf(envelope.msg) ?? '').replaceAll(token, '[REDACTED]'), call.api);
      if (error.code === 'rate-limited') bucket.until = now() + 60_000;
      throw error;
    }
    if (envelope.data === undefined) throw new TushareError('upstream-error', 'TuShare 成功响应缺少 data');
    return tableOf(envelope.data, call.api);
  };

  const release = (): void => {
    const next = waiting.values().next().value;
    if (next) next();
    else active = false;
  };

  return {
    async call(port, call) {
      const { signal } = call;
      signal?.throwIfAborted();
      if (active) {
        if (waiting.size >= 32) throw new TushareError('rate-limited', 'TuShare 请求队列已满');
        await new Promise<void>((resolve, reject) => {
          const clear = () => {
            waiting.delete(start);
            clearTimeout(timer);
            signal?.removeEventListener('abort', abort);
          };
          const start = () => { clear(); resolve(); };
          const abort = () => { clear(); reject(signal?.reason); };
          const timer = setTimeout(() => {
            clear();
            reject(new TushareError('rate-limited', 'TuShare 等待出站超时'));
          }, 5_000);
          waiting.add(start);
          signal?.addEventListener('abort', abort, { once: true });
        });
      }
      active = true;
      try {
        return await once(port, call);
      } finally {
        release();
      }
    },
  };
}
