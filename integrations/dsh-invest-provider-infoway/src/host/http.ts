/**
 * 唯一的上游调用口:一个 host + 业务段 + 路径,统一带 Key、统一判 `ret`、统一排队。
 *
 * 三件事收在这里,避免九个 venue 各写一份:
 *
 *  1. **Key 每次现解**,随调用传进来(history 拿得到 `q.credentials`,目录与盘口
 *     只能走凭据域/环境)。Key 只进请求头 `apiKey`,不进 URL、不进错误消息。
 *  2. **业务码判定**:Infoway 把「套餐没权限 / 标的不存在 / 超历史范围」放在
 *     HTTP 200 + `ret` 里,所以只看状态码会把失败当成空数组。
 *  3. **排队 + 限速退避**:同一个 Key 的 HTTP 请求共享一个每秒额度(免费档是
 *     1 次/秒)。串行队列保证同一 Key 不并发，遇到 429 只允许在途任务按预算退避重试。
 *
 * @module dsh-invest-provider-infoway/host/http
 */

import { createHash } from 'node:crypto';
import type { EgressPort } from 'dsh-invest';
import { API_ORIGIN, DEFAULT_REQUEST_INTERVAL_MS, type InfowayBusiness } from '../shared/descriptor.ts';
import { errorOfRet, errorOfStatus, InfowayError } from './errors.ts';
import { isRecord, textOf } from './parse.ts';

/** 一次接口调用。 */
export interface InfowayCall {
  /** 上游业务段:`stock` / `japan` / `india` / `korea` / `taiwan` / `crypto` / `common`。 */
  readonly business: InfowayBusiness;
  /** 业务段之后的路径,例如 `v2/batch_kline` / `basic/symbols` / `batch_depth/AAPL.US`。 */
  readonly path: string;
  readonly method?: 'GET' | 'POST';
  /** POST 的 JSON body(对象)。 */
  readonly body?: unknown;
  /** Query 参数(值会被 URL 编码)。 */
  readonly query?: Readonly<Record<string, string>>;
  /** 已经解出来的 Key。 */
  readonly key: string;
  /** 一句人话(`K 线` / `目录` / `盘口`),进错误消息。 */
  readonly what: string;
  readonly signal?: AbortSignal;
  /** 同一个 dataset 下的多次请求共享总截止时间。 */
  readonly deadline?: number;
  readonly maxRetries?: number;
}

/** 上游调用面。 */
export interface InfowayClient {
  /**
   * 发一次调用。
   * @param port - 宿主唯一出站面。
   * @param call - 业务段、路径、参数与 Key。
   * @returns 响应里的 `data`(空页是 `[]` 或 `null`,交给上层判断)。
   * @throws {@link InfowayError} 限速 / 无权限 / 标的缺失 / 形状不符。
   */
  call(port: EgressPort, call: InfowayCall): Promise<unknown>;
}

/** 调用的可注入面。 */
export interface InfowayClientOptions {
  /** 源站;测试/镜像可换。 */
  readonly origin?: string;
  /** 请求之间的基线间隔(毫秒)。可以是 getter:插件设置在线改了,下一次请求就用新值。 */
  readonly baseIntervalMs?: number | (() => number);
  /** 429 时最多重试几次(不含首次)。 */
  readonly maxRetries?: number;
  /** 等待函数;测试注入一个立即返回的版本。 */
  readonly sleep?: (ms: number) => Promise<void>;
  /** 时钟;测试注入固定值。 */
  readonly now?: () => number;
}

/** 从响应里取业务码:`ret`(行情)或 `code`(通用错误)。 */
function retCodeOf(body: unknown): number | undefined {
  if (!isRecord(body)) return undefined;
  const raw = body['ret'] ?? body['code'];
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw.trim());
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 从响应里取人话:`msg`(行情)或 `message`(通用错误)。 */
function messageOf(body: unknown): string {
  if (!isRecord(body)) return '';
  return textOf(body['msg']) ?? textOf(body['message']) ?? '';
}

/** 拼 URL;查参数值 URL 编码,路径由调用方自己编码。 */
function urlOf(origin: string, call: InfowayCall): string {
  const base = `${origin}/${call.business}/${call.path.replace(/^\/+/, '')}`;
  if (call.query === undefined) return base;
  const params = new URLSearchParams(call.query);
  return `${base}?${params.toString()}`;
}

interface Lane {
  lastStart: number;
  cooldown: number;
  until: number;
  active: boolean;
  pending: Set<() => void>;
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    const cancel = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', cancel, { once: true });
  });
}

/**
 * 造一个上游客户端。
 *
 * 队列是**每个客户端**一份:一个插件进程只有一个客户端,所以九个 venue 的目录、
 * K 线与盘口共用同一条队列 —— 限速是**按 Key** 算的,分队列反而更容易撞线。
 *
 * @param options - 源站、限速参数与可注入的时钟/等待。
 * @returns 客户端。
 */
export function createInfowayClient(options: InfowayClientOptions = {}): InfowayClient {
  const origin = (options.origin ?? API_ORIGIN).replace(/\/+$/, '');
  const baseOf = (): number => {
    const raw = typeof options.baseIntervalMs === 'function' ? options.baseIntervalMs() : options.baseIntervalMs;
    return Number.isFinite(raw) ? Math.max(0, raw as number) : DEFAULT_REQUEST_INTERVAL_MS;
  };
  const maxRetries = Math.max(0, options.maxRetries ?? 3);
  const sleep = options.sleep ?? pause;
  const now = options.now ?? (() => Date.now());

  const lanes = new Map<string, Lane>();
  const busy = () => new InfowayError('rate-limited', 'Infoway 正在冷却或排队时间过长，请稍后再试');
  const once = async (port: EgressPort, call: InfowayCall, lane: Lane): Promise<unknown> => {
    const url = urlOf(origin, call);
    const method = call.method ?? 'GET';
    const init = {
      method,
      headers: {
        apiKey: call.key,
        accept: 'application/json',
        ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
      },
      ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }),
    };

    for (let attempt = 0; ; attempt += 1) {
      call.signal?.throwIfAborted();
      const at = now();
      if (attempt === 0 && lane.until > at) throw busy();
      const next = Math.max(lane.lastStart + baseOf(), lane.until);
      if (call.deadline !== undefined && next >= call.deadline) throw busy();
      if (next > at) await sleep(next - at, call.signal);
      call.signal?.throwIfAborted();
      const start = now();
      const timeoutMs = call.deadline === undefined ? undefined : call.deadline - start;
      if (timeoutMs !== undefined && timeoutMs <= 0) throw busy();
      lane.lastStart = start;

      let response: Awaited<ReturnType<EgressPort['fetchJson']>>;
      try {
        response = await port.fetchJson(url, timeoutMs === undefined ? init : { ...init, timeoutMs });
      } catch (error) {
        throw new InfowayError(
          'upstream-error',
          `Infoway ${call.what} 请求失败:${(error instanceof Error ? error.message : String(error)).replaceAll(call.key, '[REDACTED]')}`,
        );
      }

      const ret = retCodeOf(response.body);
      if (response.status === 429 || ret === 429) {
        lane.cooldown = Math.min(Math.max(lane.cooldown * 2, 1_000), 5_000);
        lane.until = now() + lane.cooldown;
        if (attempt < (call.maxRetries ?? maxRetries)) continue;
        throw errorOfStatus(429, `Infoway ${call.what}`);
      }

      if (response.status < 200 || response.status >= 300) {
        throw errorOfStatus(response.status, `Infoway ${call.what}`);
      }
      if (!isRecord(response.body)) {
        throw new InfowayError('upstream-error', `Infoway ${call.what} 的响应不是 JSON 对象`);
      }
      if (ret === undefined) {
        throw new InfowayError('upstream-error', `Infoway ${call.what} 的响应缺少 ret`);
      }
      if (ret !== 200) {
        throw errorOfRet(ret, messageOf(response.body).replaceAll(call.key, '[REDACTED]'), call.what);
      }
      if (!('data' in response.body)) throw new InfowayError('upstream-error', 'Infoway 成功响应缺少 data');
      lane.cooldown = 0;
      lane.until = 0;
      return response.body['data'];
    }
  };

  return {
    async call(port, call) {
      const { signal, deadline } = call;
      signal?.throwIfAborted();
      const at = now();
      const id = createHash('sha256').update(call.key).digest('hex');
      for (const [key, lane] of lanes) {
        if (!lane.active && lane.until <= at && lane.lastStart + 60_000 <= at) lanes.delete(key);
      }
      const lane = lanes.get(id) ?? {
        lastStart: Number.NEGATIVE_INFINITY, cooldown: 0, until: 0, active: false, pending: new Set<() => void>(),
      };
      lanes.set(id, lane);
      if (lane.until > at || lane.pending.size >= 16) throw busy();
      if (lane.active) {
        const wait = Math.min(5_000, (deadline ?? Infinity) - at);
        if (wait <= 0) throw busy();
        await new Promise<void>((resolve, reject) => {
          const finish = (error?: unknown) => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', cancel);
            lane.pending.delete(resume);
            if (error === undefined) resolve();
            else reject(error);
          };
          const resume = () => finish();
          const cancel = () => finish(signal?.reason);
          const timer = setTimeout(() => finish(busy()), wait);
          signal?.addEventListener('abort', cancel, { once: true });
          lane.pending.add(resume);
        });
      }
      lane.active = true;
      try {
        return await once(port, call, lane);
      } finally {
        const next = lane.pending.values().next().value;
        if (next) next();
        else lane.active = false;
      }
    },
  };
}
