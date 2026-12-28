/** 只接受有限的数字行号(字符串/NaN 都算没给)。 */
function toLineNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 取错误消息;非 Error 的抛出物退化成 `String(...)`。 */
function messageOf(error: unknown): string {
  if (
    typeof error === 'object'
    && error !== null
    && typeof (error as { message?: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message;
  }
  return String(error);
}

/**
 * 从抛出的东西里找行号。
 *
 * 四来源按可靠性排序:结构化字段(`error.line`、`error.loc.line`)优先,然后才是
 * 消息里的 `line N` 与 pinets 转译器的 `at L:C` 后缀(它会给出
 * `Failed to transpile … at 3:6`)。都找不到就返回 undefined —— 不猜。
 * @param error - 抛出物。
 * @returns 行号,或 undefined。
 */
function lineOf(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null) {
    const record = error as { line?: unknown; loc?: { line?: unknown } };
    const direct = toLineNumber(record.line) ?? toLineNumber(record.loc?.line);
    if (direct !== undefined) return direct;
  }
  const message = messageOf(error);
  const named = /\bline[:\s]+(\d+)\b/i.exec(message);
  if (named !== null) return Number(named[1]);
  const transpiler = /\bat (\d+):\d+\s*$/.exec(message);
  return transpiler === null ? undefined : Number(transpiler[1]);
}

/** 把任意抛出物归一化成带 `line N:` 前缀的 Error。 */
export function normalizeError(error: unknown): Error {
  const message = messageOf(error);
  const line = lineOf(error);
  if (line === undefined) return new Error(message, { cause: error });
  const prefix = `line ${line}:`;
  // 消息本身已经带前缀时不再叠一层(pinets 的运行期错误会自己写成 `line N: …`)。
  return new Error(
    message.startsWith(prefix) ? message : `${prefix} ${message}`,
    { cause: error },
  );
}

export function engineMissingError(cause: unknown): Error {
  const error = new Error(
    '缺少 pinets:host 半需要它来执行 Pine 脚本(安装:pnpm add pinets)。',
    { cause },
  );
  (error as Error & { code?: string }).code = 'engine-missing';
  return error;
}
