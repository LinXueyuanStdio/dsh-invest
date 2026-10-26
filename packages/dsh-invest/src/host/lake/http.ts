/**
 * 控制面的请求/响应切面。
 *
 * 按宿主 `HttpRequestLike` / `HttpResponseLike` 的形状**结构重述**（`on?` 可选、
 * `statusCode` + `setHeader` + `end`），而不是 import `src/index.ts` 的私有类型——
 * 那份类型在 host 入口里，湖不应该反过来依赖它。
 *
 * @module dsh-invest/host/lake/http
 */

/** 请求（宿主形状的子集）。 */
export interface HttpRequestLike {
  readonly method?: string;
  readonly url?: string;
  on?(event: 'data' | 'end' | 'error', listener: (chunk?: unknown) => void): void;
}

/** 响应（宿主形状的子集）。 */
export interface HttpResponseLike {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

/** 读请求体（上限由调用方给）。 */
export async function readBody(req: HttpRequestLike, limitBytes: number): Promise<string | undefined> {
  if (req.on === undefined) return '';
  return new Promise<string | undefined>((resolve) => {
    let size = 0;
    const chunks: string[] = [];
    let done = false;
    const finish = (value: string | undefined): void => {
      if (done) return;
      done = true;
      resolve(value);
    };
    req.on?.('data', (chunk) => {
      const text = String(chunk ?? '');
      size += Buffer.byteLength(text);
      if (size > limitBytes) { finish(undefined); return; }
      chunks.push(text);
    });
    req.on?.('end', () => finish(chunks.join('')));
    req.on?.('error', () => finish(''));
  });
}

/** 发一个 JSON 响应。 */
export function sendJson(res: HttpResponseLike, status: number, value: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(value));
}

/** 发一个错误（扁平信封，与既有 `/dsh-invest/*` 一致）。 */
export function sendError(res: HttpResponseLike, status: number, code: string, message: string): void {
  sendJson(res, status, { code, message });
}
